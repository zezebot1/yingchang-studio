// 在 app.js 初始化前挂接公司的接口。默认保持 null，使用本地分镜、字幕和规则匹配。
// 不要将服务端密钥放进页面。接口语义、已知限制见 README.md。
window.sevenBridge = window.sevenBridge || null;
/*
window.sevenBridge = {
  // 可选。启用「当前数字人」后，一次请求返回台词、情绪、分支建议、变化和可选的 gestureId。
  // 只提出动作建议，动作由工作台在说话完毕后调用。数据格式见 SERVER.md。
  async perform(data, signal) {
    return await myStudio.direct(data, signal);
  },
  // 可选。只在「动作库 → 批量导入 → 读取数字人动作」时请求可用动作。
  async listActions({actor}, signal) {
    return await myStudio.listActions(actor, signal);
  },
  // identify 只返回当前节点内有效的分支 id 或 null，不信任外部模型提供的剧情目标或动作。
  async identify({ actor, node, input, options, history }, signal) {
    return await myStudio.classify({ actor, node, input, options, history }, signal);
  },
  // 可选，返回经服务端校验的中文短句，不能改剧情或动作，不接时沿用编剧原句。
  async compose({ actor, node, input, branch, draft, emotion, actionId }, signal) {
    return await myStudio.reply({ actor, node, input, branch, draft, emotion, actionId }, signal);
  },
  // 下面三个方法必须同时实现。mount 同步挂载容器，返回解除挂载的函数或 undefined。
  mount(container, actor) { return myStudio.attach(container, actor); },
  speak({ actor, line, emotion }, signal) {
    return myStudio.sayUntilFinished(actor, line, emotion, signal);
  },
  act({ actor, action }, signal) {
    return myStudio.playUntilFinished(actor, action.id, signal);
  }
};
*/
