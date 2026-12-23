/* 本地导入。没有网络请求、动态脚本或外部实体解析。 */
(function () {
  'use strict';
  const MB = 1024 * 1024;
  const clean = (s) => s.replace(/^\uFEFF/, '').replace(/\r\n?|\u2028|\u2029/g, '\n');
  function textBody(s) {
    if (typeof s !== 'string' || !s.trim()) throw Error('剧本为空，请先贴入正文。');
    if (s.length > 200000) throw Error('正文超过 20 万字符，请按集拆分。');
    if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(s)) throw Error('检测到二进制数据，请另存为 UTF-8 文本或 DOCX。');
    const body = clean(s);
    if (body.split('\n').some((l) => l.length > 10000))
      throw Error('单行超过 1 万字符，请在场次或段落之间换行。');
    return body;
  }

  function decode(bytes) {
    const bom =
      bytes[0] === 255 && bytes[1] === 254
        ? 'utf-16le'
        : bytes[0] === 254 && bytes[1] === 255
          ? 'utf-16be'
          : 'utf-8';
    try {
      return new TextDecoder(bom, { fatal: true }).decode(bytes);
    } catch {
      try {
        if (bom === 'utf-8') return new TextDecoder('gb18030', { fatal: true }).decode(bytes);
      } catch {}
      throw Error('文本编码无法识别，请另存为 UTF-8。');
    }
  }

  // 只读 ZIP 中央目录与 Word 正文。先检查声明大小，边解压边限制实际长度。
  async function documentXML(bytes) {
    const bad = () => {
      throw Error('DOCX 的目录、正文或校验码无效，请在 Word 里另存为标准 DOCX。');
    };
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (i) => view.getUint16(i, true),
      u32 = (i) => view.getUint32(i, true);
    let end = bytes.length - 22;
    for (; end >= Math.max(0, bytes.length - 65557); end--) {
      if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
    }
    if (end < 0 || u32(end) !== 0x06054b50 || u32(end + 4) || u16(end + 8) !== u16(end + 10)) bad();
    const count = u16(end + 10),
      start = u32(end + 16);
    if (count > 4096 || start + u32(end + 12) !== end) bad();
    const fileName = 'word/document.xml';
    const isDocument = (p, size) =>
      size === fileName.length && new TextDecoder().decode(bytes.subarray(p, p + size)) === fileName;
    let found,
      ptr = start;
    for (let i = 0; i < count; i++) {
      if (ptr + 46 > end || u32(ptr) !== 0x02014b50) bad();
      const nameLen = u16(ptr + 28);
      if (isDocument(ptr + 46, nameLen)) {
        if (found !== undefined) bad();
        found = ptr;
      }
      ptr += 46 + nameLen + u16(ptr + 30) + u16(ptr + 32);
    }
    if (ptr !== end || found === undefined) bad();
    const p = found,
      local = u32(p + 42),
      method = u16(p + 10);
    const packed = u32(p + 20),
      size = u32(p + 24);
    if (size > 8 * MB) throw Error('Word 正文 XML 超过 8 MB，请分集导入。');
    if (
      local + 30 > start ||
      u32(local) !== 0x04034b50 ||
      !isDocument(local + 30, u16(local + 26)) ||
      u16(local + 8) !== method
    )
      bad();
    if ((u16(p + 8) | u16(local + 6)) & 1) throw Error('请先移除 Word 文档密码。');
    const data = local + 30 + u16(local + 26) + u16(local + 28);
    if (data + packed > start) bad();
    const input = bytes.subarray(data, data + packed);
    let out = input;
    if (method === 8) {
      let inflater;
      try {
        inflater = new DecompressionStream('deflate-raw');
      } catch {
        throw Error('浏览器不支持解压该 DOCX，请使用新版浏览器或粘贴正文。');
      }
      const reader = new Blob([input]).stream().pipeThrough(inflater).getReader();
      out = new Uint8Array(size);
      let length = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (length + value.length > size) {
            await reader.cancel();
            bad();
          }
          out.set(value, length);
          length += value.length;
        }
      } catch {
        bad();
      }
      if (length !== size) bad();
    } else if (method !== 0 || input.length !== size) bad();
    let crc = -1;
    for (const x of out) {
      crc ^= x;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    if (~crc >>> 0 !== u32(p + 16)) bad();
    return decode(out);
  }

  function entities(s) {
    const named = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
    return s.replace(/&([^&;<\s]{1,16});|&/g, (_, key) => {
      if (Object.prototype.hasOwnProperty.call(named, key)) return named[key];
      if (/^#(?:\d+|x[\da-f]+)$/i.test(key)) {
        const cp = Number(key.slice(1).replace(/^x/i, '0x'));
        if (cp && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) return String.fromCodePoint(cp);
      }
      throw Error('文档中有无效的 XML 字符引用。');
    });
  }

  // 只提取正文段落。支持 Word 多个文字片段、制表符、换行和 FDX 角色/台词样式。
  function xmlScript(xml, fdx) {
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('此文件包含外部实体或文档类型声明，请改为粘贴纯文本。');
    const bad = () => {
      throw Error('无法读取' + (fdx ? ' FDX' : ' Word') + ' 正文，请检查文档格式。');
    };
    const token =
      /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[\w:.-]+(?:\s(?:[^<>"']|"[^"]*"|'[^']*')*)?\/?>|[^<]+/gy;
    const stack = [],
      result = [];
    let offset = 0,
      root = false,
      paragraph = null,
      person = '',
      aside = '',
      body = 0,
      deleted = 0,
      n = 0;
    function emit() {
      const s = paragraph.value.trim(),
        type = paragraph.type;
      paragraph = null;
      if (!s) return;
      if (!fdx) {
        result.push(type + s);
        return;
      }
      if (type === 'character') {
        person = s;
        aside = '';
        return;
      }
      if (type === 'parenthetical') {
        aside = s;
        return;
      }
      if (type === 'dialogue') {
        result.push((person || '台词') + aside + '：' + s);
        aside = '';
      } else {
        person = aside = '';
        result.push(type === 'scene heading' ? '场次 ' + s : s);
      }
    }
    while (offset < xml.length) {
      const match = token.exec(xml);
      if (!match || ++n > 600000) bad();
      offset = token.lastIndex;
      const raw = match[0];
      if (raw.startsWith('<?') || raw.startsWith('<!--')) continue;
      if (raw[0] !== '<' || raw.startsWith('<![CDATA[')) {
        if (!stack.length && raw.trim()) bad();
        if (paragraph && !deleted && stack.at(-1)?.name === (fdx ? 'text' : 't'))
          paragraph.value += raw[0] === '<' ? raw.slice(9, -3) : entities(raw);
        continue;
      }
      const tag = /^<(\/?)([\w:.-]+)/.exec(raw);
      const qname = tag[2],
        name = qname.split(':').pop().toLowerCase(),
        close = !!tag[1];
      if (!close) {
        if (!stack.length) {
          if (root || name !== (fdx ? 'finaldraft' : 'document')) bad();
          root = true;
        }
        if (stack.length >= 128) bad();
        stack.push({ qname, name });
        if (name === (fdx ? 'content' : 'body') && stack.length === 2) body = stack.length;
        if (name === 'del' || name === 'movefrom') deleted++;
        if (body && !deleted && name === (fdx ? 'paragraph' : 'p') && !paragraph) {
          const type = /\bType\s*=\s*["']([^"']+)["']/i.exec(raw)?.[1] || '';
          paragraph = { value: '', type: fdx ? type.toLowerCase() : '', depth: stack.length };
        }
        if (paragraph && !fdx && name === 'pstyle') {
          const style = /\bval\s*=\s*["'](?:heading|标题)\s*([1-6])["']/i.exec(raw);
          if (style) paragraph.type = '#'.repeat(Number(style[1])) + ' ';
        }
        if (paragraph && !deleted && (name === 'br' || name === 'cr' || name === 'tab'))
          paragraph.value += name === 'tab' ? '\t' : '\n';
      }
      if (close || raw.endsWith('/>')) {
        if (stack.at(-1)?.qname !== qname) bad();
        if (paragraph && paragraph.depth === stack.length) emit();
        if (stack.length === body) body = 0;
        if (name === 'del' || name === 'movefrom') deleted--;
        stack.pop();
      }
    }
    if (!root || stack.length || !result.length) bad();
    return textBody(result.join('\n'));
  }

  async function readFile(file) {
    if (!file || typeof file.name !== 'string') throw Error('请选择剧本文件。');
    const ext = file.name.toLowerCase().split('.').pop();
    if (!['docx', 'fdx', 'md', 'markdown', 'txt', 'fountain'].includes(ext))
      throw Error('支持 TXT、Markdown、Fountain、FDX 和 DOCX。其他格式请粘贴正文。');
    const limit = ext === 'docx' ? 20 : 2;
    const checkSize = (n) => {
      if (n > limit * MB) throw Error('文件超过 ' + limit + ' MB，请分集导入。');
    };
    checkSize(file.size);
    let s;
    if (typeof file.arrayBuffer === 'function') {
      const bytes = new Uint8Array(await file.arrayBuffer());
      checkSize(bytes.length);
      if (ext === 'docx') return xmlScript(await documentXML(bytes), false);
      s = decode(bytes);
    } else if (typeof file.text === 'function' && ext !== 'docx') s = await file.text();
    else throw Error('无法在此浏览器读取文件，请直接粘贴正文。');
    if (ext === 'fdx') return xmlScript(s, true);
    return textBody(s);
  }

  const player = /^(?:玩家|我|你|主控|用户|观众|主角|主角我|player|you|me)$/i;
  const generic =
    /^(?:台词|人物台词|回应|回答|回复|对白|npc|角色回复|对方|数字人|角色台词|角色回应|角色回答|开场白|开场)$/i;
  const npc = (s) => s.replace(/\s*[（(](?:V\.?O\.?|O\.?S\.?|CONT['’]?D|画外音|旁白)[)）]$/i, '').trim();
  const unquote = (s) =>
    s
      .trim()
      .replace(/^[“「『"]([\s\S]+)[”」』"]$/u, '$1')
      .trim();
  const plain = (s) =>
    s
      .replace(/^\s*>\s*/, '')
      .replace(/\*\*|__/g, '')
      .trim();
  const norm = (s) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]/gu, '');
  const short = (s, n) => Array.from(s).slice(0, n).join('');
  const number = '[0-9０-９一二三四五六七八九十百零〇两]+';
  const marker = new RegExp(
    '^(?:第(' +
      number +
      ')[场幕章节集]|(?:场次|场景|场|第|幕|节点|Scene|SC\\.)\\s*(' +
      number +
      '|[A-Za-z][\\w-]*)?)(?:[、.．:：\\s/|—-]*)(.*)$',
    'i',
  );
  const tidyLabel = (s) =>
    s
      .trim()
      .replace(/^[\[【#]|[\]】#]$/g, '')
      .trim();
  function heading(s, depth) {
    const wrapped = /^[【\[][^】\]]+[】\]]/.test(s) && !s.startsWith('[[');
    const v = (wrapped ? s.replace(/^[【\[]([^】\]]+)[】\]]\s*/, '$1 ') : s).trim();
    if (/^场景说明[:：]/.test(v)) return null;
    const end = /^(?:结局节点|结局|结尾场|结尾|终章|尾声|终场|Ending|END)(?:\s*[：:、.\-]?\s*)(.*)$/i.exec(v);
    if (end && !/^结局[是很可不就]/.test(v) && !/^end[a-z]/i.test(v)) {
      const label = end[1].trim() || '结局';
      const m = /^([A-Za-z0-9]+|[甲乙丙丁一二三四五六七八九十]+)[\s:：、.\-]+(.+)$/.exec(label);
      return { label: m?.[2] || label, aliases: [v, label, m?.[1] || ''], ending: true };
    }
    const m = marker.exec(v);
    if (
      m &&
      !/^第(?![0-9０-９一二三四五六七八九十百零〇两]+[场幕章节点集])/.test(v) &&
      !/^(?:场|幕)(?!次|景|[\s：:A-Z0-9一二三四五六七八九])/i.test(v) &&
      !/^scene[a-z]/i.test(v)
    ) {
      const no = m[1] || m[2] || '';
      return {
        label: m[3] || v,
        aliases: [no, v, m[3], no && '场景' + no, no && '场次' + no, no && '第' + no + '场'],
      };
    }
    const film =
      /^(?:(\d+[-.－]\d+|\d+[.、])\s*(.+)|((?:INT\.?\/EXT\.?|INT\.?|EXT\.?|I\/E|内景|外景|内|外)(?:\s+|[.,，。]).+)|\.(?!\.)(.+))$/i.exec(
        v,
      );
    if (film && (!film[1] || /\d[-.－]\d/.test(film[1]) || /内|外|白天|夜|日|INT|EXT/i.test(film[2]))) {
      const label = (film[2] || film[3] || film[4]).replace(/\s*#.+#$/, '');
      return { label, aliases: [v, film[1] || '', v.match(/#([^#]+)#$/)?.[1] || ''] };
    }
    if (depth || /^::\s*\S/.test(v)) return { label: v.replace(/^::\s*/, ''), aliases: [v] };
    return null;
  }

  function choice(s, inList) {
    // 带箭头的选项、Twine 链接和 Markdown 锚点采用同一种目标引用。
    const link = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(s) || /^\[([^\]]+)\]\(#([^)]+)\)$/.exec(s);
    if (link) return { text: link[1], ref: link[2] || link[1] };
    const arrow = /(?:-+>|=>|→|⇒|⟶|[，, ](?:跳转到|跳转至|进入场景|转到)\s*[:：]?)\s*(.*?)\s*$/.exec(s);
    let left = (arrow ? s.slice(0, arrow.index) : s).trim();
    const prefix =
      /^(?:[【\[]\s*)?(?:选项|选择|分支|抉择|Choice|Option)(?:\s*[0-9A-Za-z一二三四五六七八九十]+)?(?:\s*[】\]]\s*|\s*[:：.、]\s*|\s+|$)/i.exec(
        left,
      ) ||
      (arrow && /^(?:玩家|观众|Player)\s*[:：]\s*/i.exec(left));
    if (!prefix && !arrow && !inList) return null;
    if (!prefix && !inList && /^[\p{L}]{1,16}[:：]/u.test(left) && !/^[A-Z][:：]/i.test(left)) return null;
    left = left
      .slice(prefix?.[0].length || 0)
      .replace(/^(?:[（(【\[]?[A-Za-z0-9一二三四五六七八九十]{1,3}[)）】\].．、:：]\s*)/, '')
      .trim();
    if (!left && !prefix) return null;
    if (arrow && !arrow[1]) throw Error('选择箭头后缺少场次或结局名称。');
    const [label, example] = left.split(/\s*[|｜]\s*/, 2);
    return {
      text: unquote(label),
      example: example && unquote(example),
      ref: arrow ? tidyLabel(arrow[1]) : '',
    };
  }

  // 章节只承载结构。标题所在的行并入本章第一场的原文，不另造一个停顿节点。
  const chapterLine = new RegExp(
    '^(第\\s*' +
      number +
      '\\s*章|章节\\s*' +
      number +
      '|Chapter\\s+\\d+|序章(?=$|[\\s：:、·—-]))[\\s:：、.．·—-]*(.*)$',
    'i',
  );
  function chapterHeading(s) {
    const plain = s.replace(/^[【\[]([^】\]]+)[】\]]\s*/, '$1 ').trim();
    const m = chapterLine.exec(plain);
    if (!m) return null;
    return { prefix: m[1], title: m[2] || m[1] };
  }
  const annotation = /^(?:[【\[])?(支线|到访)(?:[】\]]\s*[:：]?|\s*[:：])\s*(.*)$/;

  function scan(body) {
    const rows = body.split('\n'),
      scenes = [],
      chapters = [],
      meta = {},
      people = new Set();
    let current,
      chapter,
      chapterRow,
      chapterPrefix,
      route,
      list = false,
      cue = '',
      aside = '',
      previousBlank = true;
    const start = (h) => {
      if (scenes.length >= 1000) throw Error('超过 1000 场，请分集导入。');
      const begins = chapter && scenes.at(-1)?.chapterId !== chapter.id;
      current = {
        label: begins ? chapter.title : '开场',
        aliases: [],
        ...h,
        lines: begins ? [chapterRow] : [],
        events: [],
        choices: [],
        ref: '',
      };
      if (chapter) {
        current.chapterId = chapter.id;
        current.groupNames = [chapter.title, chapterPrefix];
        if (begins) current.aliases.push(...current.groupNames);
      }
      scenes.push(current);
      route = null;
      list = false;
    };
    function add(kind, text, who = '', mood = '') {
      if (!text.trim()) return;
      if (kind === 'talk' && !player.test(who) && !generic.test(who)) people.add(who);
      (route || current).events.push({ kind, text, who, mood, row });
    }
    function speech(who, raw, mood = '') {
      const s = raw.replace(/[【\[](动作|情绪|表情)\s*[:：]\s*([^】\]]+)[】\]]/g, (_, key, value) => {
        if (key === '动作') add('motion', value.trim());
        else mood = value.trim();
        return '';
      });
      const t = /^[(（]([^()（）]{1,32})[)）]\s*(.+)$/.exec(s.trim());
      const name = npc(who);
      add('talk', unquote(t?.[2] || s), name, t?.[1] || mood);
    }
    let row = 0;
    for (let i = 0; i < rows.length; i++) {
      row = i;
      let s = plain(rows[i]);
      if (!s) {
        previousBlank = true;
        cue = aside = '';
        continue;
      }
      if (/^(?:~~~|\x60\x60\x60)/.test(s)) continue;
      if (/^(?:---+|===+|\*\*\*+)$/.test(s)) continue;
      const depth = s.match(/^#{1,6}(?=\s)/)?.[0].length || 0;
      const bullet = /^[-*+•]\s+/.test(s);
      s = s.replace(/^#{1,6}\s+|^[-*+•]\s+/, '').trim();
      const blank = previousBlank;
      previousBlank = false;
      const field = /^([^:：]{1,20})\s*[:：]\s*(.*)$/.exec(s);
      const group = chapterHeading(s);
      if (group) {
        if (Array.from(group.title).length > 300) throw Error('第 ' + (i + 1) + ' 行章节标题超过 300 字。');
        if (!chapter && scenes.length) {
          chapters.push({ id: 'chapter_0', title: '序章', goal: '' });
          for (const old of scenes) {
            old.chapterId = 'chapter_0';
            old.groupNames = ['序章'];
          }
        }
        if (chapters.length >= 100) throw Error('章节不能超过 100 个，请分集导入。');
        chapter = {
          id: 'chapter_' + (chapters.length + (chapters[0]?.id === 'chapter_0' ? 0 : 1)),
          title: group.title,
          goal: '',
        };
        chapters.push(chapter);
        chapterRow = i;
        chapterPrefix = group.prefix;
        current = route = null;
        cue = aside = '';
        list = false;
        continue;
      }
      if (chapter && !current && field && /^(?:章节目标|本章目标|章节意图)$/.test(field[1].trim())) {
        chapter.goal = field[2].trim();
        if (Array.from(chapter.goal).length > 1500)
          throw Error('第 ' + (i + 1) + ' 行章节目标超过 1500 字。');
        continue;
      }
      // 结构指令不进入演员对白。错误位置、重复或空值不能默认为无条件分支。
      const directive = annotation.exec(s);
      if (directive) {
        const where = '第 ' + (i + 1) + ' 行',
          value = directive[2].replace(/[】\]]$/, '').trim();
        if (directive[1] === '支线') {
          if (!current || route) throw Error(where + '的支线应写在场景标题下方、所有选项之前。');
          if (current.route) throw Error(where + '支线重复，每场只能归入一条支线。');
          if (!value || Array.from(value).length > 60) throw Error(where + '支线名称应为 1 至 60 字。');
          current.route = value;
        } else {
          if (!route) throw Error(where + '的到访条件应写在对应的选择下方。');
          if (route.visit) throw Error(where + '到访条件重复，每条选择只能要求到访一个场景。');
          if (!value || !norm(value)) throw Error(where + '到访条件缺少场景名，例如「到访：第一章·书房」。');
          route.visit = { ref: value, row: i };
        }
        current.lines.push(i);
        cue = aside = '';
        continue;
      }
      if (!current && !chapter) {
        if (/^《[^》]+》$/.test(s)) {
          meta.title = s.slice(1, -1);
          continue;
        }
        if (field) {
          const key = field[1].trim().toLowerCase(),
            val = field[2].trim();
          if (/^(标题|片名|剧名|作品名|剧本名|title)$/.test(key)) {
            meta.title = val.replace(/^《|》$/g, '');
            continue;
          }
          if (/^(角色|主角|演员|主要角色|actor|character)$/.test(key)) {
            meta.actor = val.split(/[，、,／/]/)[0].trim();
            continue;
          }
          if (/^(简介|故事背景|背景|导语|故事简介|setup|logline)$/.test(key)) {
            meta.setup = val;
            continue;
          }
          if (
            /^(作者|导演|编剧|author|authors|credit|source|contact|notes|draft date|copyright|date)$/.test(
              key,
            )
          )
            continue;
        }
        if (depth === 1 && !meta.title && !heading(s, 0)) {
          meta.title = s;
          continue;
        }
      }
      const h = heading(s, 0);
      const section = /^【?(?:请选择|选项|选择|分支|choices|options)】?\s*[:：]?$/i.test(s);
      const c = !section && !h && choice(s, list && (bullet || /^[A-Za-z0-9][.、:：)]/.test(s)));
      if (h || (depth && !c && !section)) {
        start(h || heading(s, depth));
        current.lines.push(i);
        cue = aside = '';
        continue;
      }
      if (!current) start({});
      current.lines.push(i);
      if (section) {
        list = true;
        continue;
      }
      if (c && c.text) {
        if (current.ending) throw Error('第 ' + (i + 1) + ' 行在结局中出现了选择，请改成普通场次。');
        if (current.choices.length >= 200) throw Error('单场不能超过 200 个选项。');
        route = { ...c, events: [], row: i };
        current.choices.push(route);
        cue = aside = '';
        continue;
      }
      const go = /^(?:跳转(?:到|至)?|转到|转至|进入|goto|→|->|=>)\s*[:：]?\s*(.+)$/i.exec(s);
      if (go && (!s.startsWith('进入') || /^进入[:： ]/.test(s))) {
        (route || current).ref = tidyLabel(go[1]);
        continue;
      }
      if (/^(?:【?完】?|全剧终|剧终|THE END|FADE OUT[.:]?)$/i.test(s)) continue;
      const tag =
        /^(?:[【\[])?(动作|情绪|表情|关键词|关键字|旁白|场景说明|环境|画面|说明|舞台提示|镜头|音效|action|emotion|keywords|narration)(?:[】\]]\s*[:：]?|[:：])\s*(.*)$/i.exec(
          s,
        );
      if (tag) {
        const kind = /^(动作|action)$/i.test(tag[1])
          ? 'motion'
          : /^(情绪|表情|emotion)$/i.test(tag[1])
            ? 'mood'
            : /^(关键词|关键字|keywords)$/i.test(tag[1])
              ? 'keys'
              : 'desc';
        add(kind, tag[2].replace(/[】\]]$/, '').trim());
        continue;
      }
      const stage = /^[（(【\[]([^()（）【】[\]]+)[)）】\]]$/.exec(s);
      if (stage) {
        if (cue) aside = stage[1];
        else add('stage', stage[1]);
        continue;
      }
      const a =
        /^([^：:，,。！!？?（()）【】\[\]“”]{1,28}?)(?:[（(]([^（）()]{1,24})[)）])?\s*[:：]\s*(.*)$/.exec(s);
      if (a && !/^(?:https?|[0-9０-９]+)$/i.test(a[1]) && !/[”」』"].{0,18}[“「『"]/.test(a[3])) {
        cue = generic.test(a[1])
          ? a[1]
          : a[1].replace(/(?:轻声|小声|低声|笑着|大声)?(?:说道|问道|回答道|答道|说|问|答)$/, '').trim() ||
            a[1];
        if (a[3]) {
          speech(cue, a[3], a[2]);
          cue = '';
        } else aside = a[2] || '';
        continue;
      }
      const bracketed = /^[【\[]([^】\]]{1,24})[】\]]\s*[:：]?\s*(.+)$/.exec(s);
      if (bracketed) {
        speech(bracketed[1], bracketed[2]);
        continue;
      }
      const next = rows[i + 1]?.trim();
      if (
        next &&
        (s.startsWith('@') ||
          (blank && /^[A-Z][A-Z0-9 .'\-]{0,28}(?:\s*\([^)]+\))?$/.test(s)) ||
          (blank && (s === meta.actor || player.test(s))))
      ) {
        cue = npc(s.replace(/^@/, ''));
        continue;
      }
      if (cue) {
        speech(cue, s, aside);
        aside = '';
        continue;
      }
      // 散文只提取明确引语，句首/句尾的叙述保留在场景说明里。
      const quoted =
        /(?:([\p{L}·]{1,10}?)(?:轻声|小声|低声|笑着|大声)?(?:说道|问道|回答道|答道|说|问|答)[：:,，]?\s*)?[“「『"]([^”」』"]+)[”」』"](?:[，,]?\s*([\p{L}·]{1,8}?)(?:说|问|答)(?=[。.!！]|$)[。.!！]?)?/gu;
      let pos = 0;
      for (const q of s.matchAll(quoted)) {
        add('desc', s.slice(pos, q.index).trim());
        speech(q[1] || q[3] || '台词', q[2]);
        pos = q.index + q[0].length;
      }
      add('desc', s.slice(pos));
    }
    if (!scenes.length) throw Error('未找到剧本正文，请在标题后添加场次和台词。');
    return { scenes, chapters, meta, people, rows };
  }

  // 到访只能引用场景名或“章节·场景名”，不能用整章的首场冒充指定场景。
  function visitReferences(scenes) {
    const names = new Map(), refs = new Map();
    const register = (key, scene) => {
      if (key) names.set(key, names.has(key) && names.get(key) !== scene ? null : scene);
    };
    for (const scene of scenes) {
      register(norm(scene.label), scene);
      for (const group of scene.groupNames || []) register(norm(group) + norm(scene.label), scene);
    }
    for (const scene of scenes) {
      for (const c of scene.choices) {
        if (!c.visit) continue;
        const { ref, row } = c.visit;
        const prior = names.get(norm(ref));
        const where = '第 ' + (row + 1) + ' 行到访条件「' + short(ref, 40) + '」';
        if (prior === null) throw Error(where + '重名，请用「第一章·书房」区分章节，或改用唯一场景名。');
        if (!prior) throw Error(where + '找不到对应场景，请填写一个已有场景名。');
        if (prior === scene) throw Error(where + '不能指定当前场景。');
        if (prior.ending) throw Error(where + '不能指定结局。');
        refs.set(c, prior);
      }
      if (scene.choices.length && scene.choices.every(c => c.visit))
        throw Error('「' + scene.label + '」请至少保留一条无条件分支，避免玩家无法继续。');
    }
    return refs;
  }

  // 原稿明确写出的支线和到访条件不能因模型漏填、移位或改写而失效。
  function checkAnnotations(text, project) {
    const body = clean(text);
    if (!body.split('\n').some(s => annotation.test(plain(s).replace(/^#{1,6}\s+|^[-*+•]\s+/, '')))) return;
    const { scenes } = scan(body);
    const refs = visitReferences(scenes);
    const chapters = new Map((project.chapters || []).map(c => [c.id, c.title]));
    const matches = scene => project.nodes.filter(n => n.name === scene.label &&
      (!scene.groupNames || chapters.get(n.chapterId) === scene.groupNames[0]));
    for (const scene of scenes) {
      if (!scene.route && !scene.choices.some(c => c.visit)) continue;
      const nodes = matches(scene);
      if (scene.route && !nodes.some(n => n.route === scene.route))
        throw Error('模型未保留「' + scene.label + '」的支线「' + scene.route + '」，请重新编排或使用本地解析。');
      for (const c of scene.choices) {
        if (!c.visit) continue;
        const prior = matches(refs.get(c));
        const labels = [c.text, c.example].filter(Boolean);
        if (prior.length !== 1 || !nodes.some(n => n.branches.some(b =>
          b.requires === prior[0].id && (labels.includes(b.name) || labels.includes(b.example)))))
          throw Error('模型未保留第 ' + (c.visit.row + 1) + ' 行「' + short(c.text, 40) + '」的到访条件，请重新编排或使用本地解析。');
      }
    }
  }
  function library(actions) {
    if (actions === undefined) return [];
    if (!Array.isArray(actions) || actions.length > 2000) throw Error('动作库应为不超过 2000 项的数组。');
    const ids = new Set();
    return actions.map((a) => {
      const { id, label, from, to, shot, ms } = a || {};
      if (
        ![id, label, from, to].every(
          (s) => typeof s === 'string' && s.trim() && Array.from(s).length <= 300,
        ) ||
        ids.has(id) ||
        !/^[\w-]+$/.test(id) ||
        !['face', 'keep', 'play', 'mail'].includes(shot) ||
        !Number.isInteger(ms) ||
        ms < 300 ||
        ms > 12000
      )
        throw Error('动作库中有无效记录或重复编号，请先检查动作库。');
      ids.add(id);
      return { id, label, from, to, shot, ms, ...(['plot','gesture','preview'].includes(a.use)?{use:a.use}:{}) };
    });
  }

  function poses(nodes, actions, warn) {
    // 纯对白两端必须是同一姿态。先合并这些节点，再由明确标注的动作约束姿态。
    const root = new Map(nodes.map((n) => [n.id, n.id]));
    function find(id) {
      while (id !== root.get(id)) {
        root.set(id, root.get(root.get(id)));
        id = root.get(id);
      }
      return id;
    }
    const byId = new Map(actions.map((a) => [a.id, a])),
      pose = new Map();
    const links = nodes.flatMap((n) => n.branches.map((b) => ({ start: n.id, b })));
    for (const { start, b } of links) if (!b.actionId) root.set(find(start), find(b.to));
    let conflict = false;
    for (const { start, b } of links)
      if (b.actionId) {
        const a = byId.get(b.actionId);
        for (const [group, p] of [
          [find(start), a.from],
          [find(b.to), a.to],
        ]) {
          if (pose.has(group) && pose.get(group) !== p) conflict = true;
          pose.set(group, p);
        }
      }
    if (conflict) {
      warn('动作之间的起止姿态冲突。已保留动作库并解除本稿所有动作绑定，请在编排页重新确认。');
      for (const { b } of links) b.actionId = '';
      pose.clear();
    }
    for (const node of nodes) node.pose = pose.get(find(node.id)) || actions[0]?.from || '桌前';
  }

  function parse(text, options = {}) {
    if (!options || typeof options !== 'object') throw Error('导入选项必须为对象。');
    if (typeof text !== 'string') throw Error('请选择文件或粘贴剧本文本。');
    if (/^\s*(?:<\?xml[^>]*>\s*)?(?:<!DOCTYPE\b|<FinalDraft\b)/i.test(text)) {
      if (text.length > 2 * MB) throw Error('FDX 超过 2 MB，请按集拆分。');
      text = xmlScript(text, true);
    }
    const body = textBody(text);
    const { meta, scenes, chapters, people, rows } = scan(body);
    const actions = library(options.actions);
    const warnings = new Set();
    const warn = (s) => {
      if (warnings.size < 24) warnings.add(s);
      else warnings.add('提示较多，请结合原文逐场校对。');
    };
    const opt = (key) => (typeof options[key] === 'string' ? options[key].trim() : '');
    const bound = (s, max, field) => {
      const value = s.trim();
      if (!value) throw Error(field + '不能为空，请检查空括号或空白行。');
      if (value.length > max && Array.from(value).length > max)
        throw Error(field + '超过 ' + max + ' 字，请拆分或缩短后再导入。');
      return value;
    };
    const title = bound(
      opt('title') || meta.title || opt('fileTitle') || (scenes[0].label === '开场' ? '未命名剧本' : scenes[0].label),
      300,
      '标题',
    );
    const actor = bound(opt('actor') || meta.actor || [...people][0] || '主讲人', 300, '演员名');
    const actorId = opt('actorId') || 'actor_1';
    if (!/^[\w-]{1,300}$/.test(actorId))
      throw Error('演员编号请使用 1 至 300 个英文字母、数字、下划线或短横线。');
    const voice =
      [...people].find((p) => p === actor) || [...people].find((p) => actor.includes(p)) || [...people][0];
    if (voice && !actor.includes(voice))
      warn('已将原稿中的「' + voice + '」台词分配给「' + actor + '」，请核对。');
    if (people.size > 1) warn('单演员排演。除「' + voice + '」外的有名角色对白暂作玩家示例，请核对说话人。');
    const mine = (e) => e.kind === 'talk' && (e.who === voice || generic.test(e.who));
    const interactive = scenes.some((s) => s.choices.length);
    if (!interactive)
      warn(options.beatFlow?'识别为线性剧本。连续角色台词自动播放，遇到玩家台词才等待输入。':'识别为线性剧本，按原稿顺序排演。没有玩家台词的回合用“继续”推进，未新增剧情分支。');
    const hasDialogue = scenes.some((s) => s.events.some(mine) || s.choices.some((c) => c.events.some(mine)));
    if (!hasDialogue) {
      warn('未识别到角色对白，叙述文字只放在场景说明中。请用“角色名：台词”补充需要说出的内容。');
    }

    // 无对话的普通散文按段落分页。每段仍可查到原稿，翻页不会生成虚构台词。
    if (
      !hasDialogue &&
      !interactive &&
      scenes.every((s) => !s.ref && !s.ending && s.events.every((e) => e.kind === 'desc'))
    ) {
      const pages = [];
      for (const s of scenes) {
        const chunks = [];
        let group = [],
          width = 0;
        for (const e of s.events) {
          const chars = Array.from(e.text);
          for (let i = 0; i < chars.length; i += 1200) {
            const part = chars.slice(i, i + 1200).join('');
            if (group.length && (group.at(-1).row + 1 < e.row || width + part.length > 1200)) {
              chunks.push(group);
              group = [];
              width = 0;
            }
            group.push({ ...e, text: part });
            width += part.length + 1;
          }
        }
        if (group.length) chunks.push(group);
        if (!chunks.length) continue;
        chunks.forEach((events, k) => {
          pages.push({
            ...s,
            label: k ? short(s.label, 280) + ' · ' + (k + 1) : s.label,
            events,
            lines: [k ? events[0].row : s.lines[0], events.at(-1).row],
          });
        });
      }
      if (!pages.length) throw Error('没有可排演的正文，请在场次下填写台词或说明。');
      if (pages.length > 1000) throw Error('段落超过 1000 个，请分集导入。');
      scenes.splice(0, scenes.length, ...pages);
    }

    const aliases = new Map(),
      scoped = new Map();
    function register(map, k, scene) {
      if (k) map.set(k, map.has(k) && map.get(k) !== scene ? null : scene);
    }
    for (const scene of scenes) {
      for (const a of [scene.label, ...scene.aliases]) {
        const k = norm(a);
        register(aliases, k, scene);
        if (k && scene.chapterId) {
          register(scoped, scene.chapterId + '/' + k, scene);
          for (const group of scene.groupNames) register(aliases, norm(group) + k, scene);
        }
      }
    }
    function target(ref, row, scene) {
      const k = norm(ref),
        where = '第 ' + (row + 1) + ' 行';
      const find = (id) =>
        scoped.has(scene.chapterId + '/' + id) ? scoped.get(scene.chapterId + '/' + id) : aliases.get(id);
      let dest = find(k);
      if (dest === undefined) dest = find(k.replace(/^(?:结局|场次|场景|节点|scene|ending)/, ''));
      if (dest === null) throw Error(where + '的目标「' + short(ref, 40) + '」重名，请改用唯一场次名。');
      if (!dest) throw Error(where + '找不到目标「' + short(ref, 40) + '」，请补上对应的场次或结局。');
      return dest;
    }
    const marks = new Map();
    for (const a of actions)
      for (const key of [a.id, a.label]) {
        marks.set(key, marks.has(key) && marks.get(key) !== a.id ? '' : a.id);
      }
    function direction(s) {
      const name = s.replace(/^[（(]|[)）.。]$/g, '').trim();
      return marks.get(name) || '';
    }
    function performance(events) {
      const speech = [],
        examples = [],
        keys = [];
      let mood = '',
        actionId = '';
      for (const e of events) {
        if (e.kind === 'talk') {
          if (!mine(e)) {
            examples.push(e.text);
            continue;
          }
          speech.push(e.text);
          if (e.mood && !direction(e.mood)) mood = e.mood;
        }
        if (e.kind === 'mood') mood = e.text;
        if (e.kind === 'keys') keys.push(e.text);
        let motion = '';
        if (e.kind === 'motion' || e.kind === 'stage') motion = e.text;
        if (e.kind === 'talk' && direction(e.mood)) motion = e.mood;
        if (motion) {
          const id = direction(motion);
          if (id) {
            if (actionId && actionId !== id) warn('一个回合只执行一个动作，已采用最后一个匹配的动作。');
            actionId = id;
          } else if (e.kind === 'motion')
            warn(
              '第 ' + (e.row + 1) + ' 行动作「' + short(motion, 32) + '」未匹配到唯一的库内动作，暂不绑定。',
            );
          else if (
            /^(?:微笑|愤怒|害怕|低声|轻声|迟疑|紧张|平静|惊讶|笑|难过|犹豫|温柔|高兴|激动|哭泣|哽咽)$/.test(
              motion,
            )
          )
            mood = motion;
        }
      }
      return {
        speech: speech.join('\n'),
        example: examples.join(' '),
        mood,
        actionId,
        keys: keys.join('，'),
      };
    }
    const description = (events) =>
      events
        .filter((e) => e.kind === 'desc' || (e.kind === 'stage' && !direction(e.text)))
        .map((e) => e.text)
        .join('\n');
    // 一轮最多承载一个演员的答复。连续台词拆成顺序回合，只有显式选择才产生并列路线。
    const entries = [],
      sources = {},
      nodes = [];
    let edgeCount = 0;
    function node(scene, name, line, src, ending = false) {
      if (nodes.length >= 1000) throw Error('排演节点超过 1000 个，请按集拆分。');
      const item = {
        id: 'scene_' + (nodes.length + 1),
        name: bound(name, 300, '场次名'),
        line: bound(line, 1500, '场景说明'),
        ending,
        pose: '桌前',
        branches: [],
      };
      if (chapters.length) item.chapterId = scene?.chapterId || nodes.at(-1)?.chapterId;
      if (scene?.route) item.route = scene.route;
      sources[item.id] = src;
      nodes.push(item);
      if (scene && !scene.first) scene.first = item;
      return item;
    }
    const sceneSource = (scene, start, end) =>
      rows.slice(start ?? scene.lines[0], (end ?? scene.lines.at(-1)) + 1).join('\n');
    const pending = [];
    function connect(from, events, spec, dest) {
      if (++edgeCount > 10000) throw Error('分支总数超过 10000，请分集导入。');
      pending.push({ from, perf: performance(events), spec, dest });
    }
    let setup = meta.setup || '';
    for (let si = 0; si < scenes.length; si++) {
      const scene = scenes[si],
        first = si === 0,
        following = scenes[si + 1];
      const source = () => sceneSource(scene);
      if (scene.ending) {
        if (scene.ref) throw Error('结局「' + scene.label + '」不能再跳转。请改用场次。');
        const endingText = scene.events
          .filter((e) => ['desc', 'stage', 'talk'].includes(e.kind))
          .map((e) => (e.kind === 'talk' ? e.who + '：' + e.text : e.text))
          .join('\n');
        node(scene, scene.label, endingText || scene.label, source(), true);
        if (scene.events.some((e) => e.kind === 'talk'))
          warn('结局中的对白作为结尾字幕展示。需要发声的台词请写在跳转前。');
        continue;
      }
      let chunk = [],
        spoken = false,
        turns = [];
      function flush() {
        turns.push(chunk);
        chunk = [];
        spoken = false;
      }
      for (const e of scene.events) {
        if (spoken && (e.kind === 'talk' || e.kind === 'desc')) flush();
        chunk.push(e);
        if (mine(e)) spoken = true;
      }
      if (chunk.length) flush();
      const intro = turns[0] || [];
      const firstReply = performance(intro);
      if (first && !setup) setup = description(intro);
      let initial = '';
      if (!options.beatFlow && first && firstReply.speech && !firstReply.example) {
        initial = firstReply.speech;
        turns.shift();
        if (firstReply.actionId) warn('开场只显示台词，开场动作请移至第一个回应之后。');
      }
      // 纯说明段落作为下一次交互的地点或状态，不送入 TTS。
      let tail = [];
      if (
        turns.length &&
        !turns
          .at(-1)
          .some((e) => e.kind === 'talk' || e.kind === 'motion' || (e.kind === 'stage' && direction(e.text)))
      )
        tail = turns.pop();
      if (!initial && !turns.length && !scene.choices.length && !scene.ref && !following) {
        node(scene, scene.label, description(tail) || scene.label, source(), true);
        continue;
      }
      const label = (i) => (i === 0 ? scene.label : short(scene.label, 280) + ' · ' + (i + 1));
      let prev;
      function step(events, i, explicit = false) {
        const srcStart =
          i === 0 ? scene.lines[0] : (events[0]?.row ?? scene.choices[0]?.row ?? scene.lines.at(-1));
        const srcEnd = explicit ? scene.lines.at(-1) : (events.at(-1)?.row ?? scene.lines.at(-1));
        const context = description(events);
        if (first && !i && !setup) setup = context;
        const line = first && !i ? initial || '……' : context || scene.label;
        const n = node(scene, label(i), line, sceneSource(scene, srcStart, srcEnd));
        if (prev) connect(prev.node, prev.events, null, n);
        prev = { node: n, events };
        return n;
      }
      // 没有开场对白时第一行保持静默，不让演员朗读舞台提示。
      if (first && !initial && !options.beatFlow) warn('原稿没有独立的开场台词，开场保留省略号。');
      // A final question before explicit options is the prompt, not a second spoken turn.
      let prompt='';
      if(options.beatFlow && scene.choices.length && turns.length && !tail.length){
        const last=performance(turns.at(-1));
        if(last.speech && !last.actionId && !last.example && (turns.length===1 || /[?？]$/.test(last.speech))){
          prompt=last.speech;
          tail=turns.pop();
        }
      }
      for (const [i, events] of turns.entries()) step(events, i);
      if (scene.choices.length) {
        if (scene.ref) throw Error('场次「' + scene.label + '」同时存在整场跳转与分支跳转，请保留一种。');
        const n = step(tail, turns.length, true);
        if(options.beatFlow){
          n.kind='choice';
          n.line=bound(prompt || description(tail) || '你会怎么做？',1500,'选择提示');
        }
        const examples = new Set();
        for (const c of scene.choices) {
          const key = norm(c.text);
          if (examples.has(key)) throw Error('第 ' + (c.row + 1) + ' 行选项重复，请给出不同的玩家表达。');
          examples.add(key);
          let dest;
          if (c.ref) dest = target(c.ref, c.row, scene);
          else if (aliases.get(key) && aliases.get(key) !== scene) dest = aliases.get(key);
          else if (!following) {
            dest = node(null, short(c.text, 80), '原稿到此结束。', rows[c.row], true);
            warn('末场存在未标目标的选项。已在各自原文末尾停止排演，请核对结局。');
          } else throw Error('第 ' + (c.row + 1) + ' 行选项缺少目标，请在选项后写“→ 场次名”。');
          connect(n, c.events, c, dest);
        }
      } else {
        const dest = scene.ref ? target(scene.ref, scene.lines.at(-1), scene) : following;
        if (!prev) step(tail, 0, true);
        if (tail.length && turns.length && dest) {
          // 合并纯转场说明，避免给演员新增无意义的一轮沉默。
          sources[prev.node.id] += '\n' + sceneSource(scene, tail[0].row);
          warn('转场说明已保留在对应节点原文，请核对是否需要单独的镜头。');
        }
        const end =
          dest ||
          node(
            null,
            '终场',
            description(tail) || '原稿到此结束。',
            sceneSource(scene, tail[0]?.row ?? scene.lines.at(-1)),
            true,
          );
        connect(prev.node, prev.events, null, end);
      }
      entries.push(scene);
    }
    // 多回合场景只需到访第一回合。被引用的场景和具名支线必须保留独立入口。
    const required = visitReferences(scenes),
      anchors = new Set();
    for (const [c, prior] of required) {
      if (prior.first.ending) throw Error('第 ' + (c.visit.row + 1) + ' 行到访条件不能指定结局。');
      anchors.add(prior.first);
    }
    // 无附带回答的分支可以直接使用目标场首句，所有入口一致时才前移，避免重复说话。
    const incoming = new Map(),
      outgoing = new Map();
    for (const edge of pending) {
      edge.to = edge.dest.first || edge.dest;
      if (!incoming.has(edge.to)) incoming.set(edge.to, []);
      incoming.get(edge.to).push(edge);
      if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
      outgoing.get(edge.from).push(edge);
    }
    const remove = new Set();
    for (const s of options.beatFlow?[]:entries.slice(1)) {
      const outs = outgoing.get(s.first),
        ins = incoming.get(s.first);
      if (
        s.route || anchors.has(s.first) ||
        !ins?.length ||
        ins.some((e) => e.from.chapterId !== s.first.chapterId) ||
        outs?.length !== 1 ||
        ins.some((e) => !e.spec || e.perf.speech || e.perf.example || e.perf.actionId || e.from === s.first)
      )
        continue;
      const reply = outs[0];
      if (
        !reply.perf.speech ||
        reply.spec ||
        reply.perf.example ||
        reply.to === s.first ||
        s.first.line !== s.label ||
        remove.has(reply.to) ||
        ins.some((e) => remove.has(e.from))
      )
        continue;
      for (const e of ins) {
        e.perf = { ...reply.perf, keys: e.perf.keys, mood: e.perf.mood || reply.perf.mood };
        e.to = reply.to;
        const combined = sources[e.from.id] + '\n' + sources[s.first.id];
        if (combined.length <= body.length && body.includes(combined)) sources[e.from.id] = combined;
      }
      remove.add(s.first);
    }
    for (const { from, perf, spec, to } of pending) {
      if (remove.has(from)) continue;
      const example = bound(perf.example || spec?.example || spec?.text || '继续', 300, '玩家示例');
      const name = short(spec?.text || perf.example || '继续', 18);
      const keys =
        (perf.keys || norm(example) || name)
          .split(/[，,、|]/)
          .map((k) => k.trim())
          .filter(Boolean)
          .join('，') || '继续';
      const direct=options.beatFlow && !!spec && !perf.speech;
      if(options.beatFlow && !spec && !perf.example && perf.speech){
        from.kind='dialogue';
        from.mode='fixed';
        from.line=bound(perf.speech,1500,'角色台词');
      }
      if (!perf.speech && !direct) warn('部分转场没有对应的角色回复，已用“……”保留停顿。请在排演前检查这些台词。');
      from.branches.push({
        id: 'option_' + (from.branches.length + 1),
        name,
        example,
        keywords: bound(keys, 1500, '关键词'),
        ...(direct?{direct:true,line:''}:{line: bound(perf.speech || '……', 1500, '角色台词')}),
        emotion: bound(perf.mood || '平静', 300, '情绪'),
        actionId: perf.actionId,
        to: to.id,
        ...(required.has(spec) ? { requires: required.get(spec).first.id } : {}),
      });
    }
    for (const n of remove) delete sources[n.id];
    const kept = nodes.filter((n) => !remove.has(n));
    poses(kept, actions, warn);
    const project = {
      version: 1,
      title,
      actor,
      actorId,
      setup: bound(setup || scenes[0].label, 1500, '故事背景'),
      nodes: kept,
      actions,
    };
    if (chapters.length) project.chapters = chapters;
    // 即使单独加载没有 schema.js，也拒绝无法进入或只有死循环的情节。
    const links = new Map(kept.map((n) => [n.id, n.branches.map((b) => b.to)])),
      back = new Map(kept.map((n) => [n.id, []]));
    for (const [id, edges] of links) for (const t of edges) back.get(t).push(id);
    function visit(ids, map) {
      const seen = new Set(ids);
      for (const id of seen) for (const next of map.get(id)) seen.add(next);
      return seen;
    }
    const reached = visit([kept[0].id], links),
      finish = visit(
        kept.filter((n) => n.ending).map((n) => n.id),
        back,
      );
    for (const n of kept) {
      if (!reached.has(n.id))
        throw Error('从开场无法到达「' + n.name + '」，请补上指向该场的选项或检查场次名。');
      if (!finish.has(n.id)) throw Error('「' + n.name + '」没有通往结局的路径，请为循环加一个出口。');
    }
    if (typeof window !== 'undefined' && typeof window.checkProject === 'function') {
      const issues = window.checkProject(project);
      if (issues.length) throw Error(issues.join('\n'));
    }
    return { project, warnings: [...warnings], sources };
  }
  const Arrange = { readFile, parse, checkAnnotations };
  if (typeof window !== 'undefined') window.Arrange = Arrange;
  if (typeof module !== 'undefined' && module.exports) module.exports = Arrange;
})();
