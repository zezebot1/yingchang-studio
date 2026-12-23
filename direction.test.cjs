'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup() {
  const current = { id: 'first', pose: 'standing' };
  const end = { id:'other', pose:'standing' };
  const actions = [
    {id:'wave',from:'standing',to:'standing',use:'gesture'},
    {id:'unlock',from:'standing',to:'standing',use:'plot'},
    {id:'sit',from:'standing',to:'sitting',use:'gesture'},
    {id:'nod',from:'standing',to:'standing',use:'gesture'}
  ];
  const project = {actor:'小雨', actorId:'av_11',nodes:[current,end],actions};
  const flow = {direction:[{id:'first',key:'av_22',name:'小明',driver:'avatar22',moves:['wave','sit','unlock']}]};
  const api = vm.runInNewContext(fs.readFileSync(require.resolve('./direction.js'),'utf8')+'\nSceneDirection',{book:{flow},project});
  return {api,flow,project,current,end,actions};
}
test('角色根据场景解析，收起玩家菜单保留演员引用，清除本场设置后跟随主演',()=>{
  const {api,current,end,flow,project}=setup();
  assert.equal(api.actor(current).id,'avatar22');
  assert.equal(api.actor(current).key,'av_22');
  assert.equal(api.actor(end).id,'av_11');
  assert.equal(api.gestures(current).length,1);
  api.put(flow,project,{...flow.direction[0],moves:[]});
  assert.equal(api.actor(current).name,'小明');
  assert.equal(api.select(current),'');
  api.put(flow,project,{id:current.id,key:'',moves:[]});
  assert.equal(api.actor(current).name,'小雨');
  assert.equal(flow.direction.length,0);
});
test('手选回应只能覆盖普通表演，不能改写剧情动作、跨姿态、澄清或回归',()=>{
  const {api,current,end,actions}=setup();
  const plan={kind:'choice',dest:1,action:actions[3]};
  assert.equal(api.resolve(current,plan,'wave'),actions[0]);
  assert.equal(plan.action.id,'nod');
  assert.throws(()=>api.resolve(current,plan,'nod'),/未开放/);
  assert.throws(()=>api.resolve(current,plan,'sit'),/未开放/);
  assert.throws(()=>api.resolve(current,plan,'unlock'),/未开放/);
  assert.equal(api.resolve(current,{...plan,action:actions[1]},'wave'),null);
  assert.equal(api.resolve(current,{...plan,kind:'clarify'},'wave'),null);
  assert.equal(api.resolve(current,plan,'wave',true),null);
  end.pose='sitting';
  assert.equal(api.resolve(current,plan,'wave'),null);
});
