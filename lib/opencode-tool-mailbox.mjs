import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { parse } from 'acorn';

const maxBytes = 4_000_000;
const queued=Symbol('inert Prism proposal');
const denied = () => new Error('OpenCode requested native execution instead of an allowed Prism tool. No native code was executed.');
function literal(node,values,allowQueued=false) {
  if(node?.type==='Identifier' && values.has(node.name)) {
    const value=values.get(node.name);if(value===queued && !allowQueued)throw denied();return value;
  }
  if (node?.type === 'Literal' && !node.regex && (node.value === null || ['string','boolean','number'].includes(typeof node.value))) {
    if (typeof node.value === 'number' && !Number.isFinite(node.value)) throw denied();return node.value;
  }
  if (node?.type === 'UnaryExpression' && ['-','+'].includes(node.operator) && node.argument?.type === 'Literal' && typeof node.argument.value === 'number') {
    const value=node.operator==='-'?-node.argument.value:node.argument.value;if(!Number.isFinite(value))throw denied();return value;
  }
  if(node?.type==='TemplateLiteral') {
    let text=node.quasis[0].value.cooked;
    for(let i=0;i<node.expressions.length;i++){const value=literal(node.expressions[i],values);if(!['string','number','boolean'].includes(typeof value))throw denied();text+=String(value)+node.quasis[i+1].value.cooked;}
    return text;
  }
  if(node?.type==='BinaryExpression' && node.operator==='+') {
    const a=literal(node.left,values),b=literal(node.right,values);
    if(!['number','string'].includes(typeof a)||!['number','string'].includes(typeof b))throw denied();const value=a+b;
    if(typeof value==='number'&&!Number.isFinite(value))throw denied();return value;
  }
  if(node?.type==='ArrayExpression')return node.elements.map(element=>literal(element,values,allowQueued));
  if(node?.type==='ObjectExpression') {
    const result=Object.create(null);
    for(const prop of node.properties) {
      if(prop.type!=='Property'||prop.computed||prop.method||prop.kind!=='init')throw denied();
      const key=prop.key.type==='Identifier'?prop.key.name:prop.key.type==='Literal'?prop.key.value:null;
      if(typeof key!=='string'||Object.hasOwn(result,key))throw denied();result[key]=literal(prop.value,values,allowQueued);
    }
    return result;
  }
  throw denied();
}

// Parse proposals as data. Never evaluate the runtime's execute code, including
// code that merely appears to invoke an allowed tool. Literal bindings and
// Promise.all support independent batches without running a promise or script.
export function proposedPrismCalls(code,tools) {
  if(typeof code!=='string'||Buffer.byteLength(code)>maxBytes)throw denied();
  const ast=parse(code,{ecmaVersion:'latest',allowReturnOutsideFunction:true,allowAwaitOutsideFunction:true});
  const calls=[],values=new Map(),allowed=new Set(tools.map(tool=>tool.name));let returned=false;
  function value(node,returning=false) {
    if(node?.type==='AwaitExpression')return value(node.argument,returning);
    if(node?.type==='CallExpression') {
      const member=node.callee,space=member?.object;
      if(node.optional||member?.type!=='MemberExpression'||member.computed||member.optional)throw denied();
      if(space?.type==='Identifier'&&space.name==='Promise'&&['all','allSettled'].includes(member.property.name)&&node.arguments.length===1&&node.arguments[0].type==='ArrayExpression') {
        const result=node.arguments[0].elements.map(item=>value(item));if(result.some(item=>item!==queued))throw denied();return result;
      }
      if(space?.type!=='MemberExpression'||space.computed||space.optional||space.object?.type!=='Identifier'||space.object.name!=='tools'||space.property?.name!=='prism'||!allowed.has(member.property?.name)||node.arguments.length>1)throw denied();
      if(!node.arguments.length && tools.find(tool=>tool.name===member.property.name)?.parameters?.required?.length)throw denied();
      const args=node.arguments.length?literal(node.arguments[0],values):Object.create(null);if(!args||typeof args!=='object'||Array.isArray(args))throw denied();
      calls.push({name:member.property.name,arguments:args});if(calls.length>4)throw denied();return queued;
    }
    if(returning&&node?.type==='ArrayExpression')return node.elements.map(item=>value(item,true));
    return literal(node,values,returning);
  }
  function bind(pattern,result) {
    if(pattern.type==='Identifier') {if(values.has(pattern.name))throw denied();values.set(pattern.name,result);return;}
    if(pattern.type==='ArrayPattern'&&Array.isArray(result)&&pattern.elements.length===result.length) {pattern.elements.forEach((item,index)=>bind(item,result[index]));return;}
    throw denied();
  }
  for(const statement of ast.body) {
    if(returned)throw denied();
    if(statement.type==='EmptyStatement')continue;
    if(statement.type==='VariableDeclaration')for(const declaration of statement.declarations)bind(declaration.id,value(declaration.init));
    else if(statement.type==='ExpressionStatement') {const count=calls.length;value(statement.expression);if(calls.length===count)throw denied();}
    else if(statement.type==='ReturnStatement'){value(statement.argument,true);returned=true;}
    else throw denied();
  }
  if(!calls.length)throw denied();return calls;
}
// Discovery only plus capture of action proposals. Actual tools and all their
// side effects remain in Prism's journal/approval executor, outside ACP.
export async function openPrismToolMailbox(tools,onCalls) {
  const token=randomBytes(32).toString('base64url'),allowed=new Map(tools.map(tool=>[tool.name,tool]));let captured=false;
  const server=createServer(async(req,res)=>{
    if(req.headers.authorization !== 'Bearer '+token){res.writeHead(401);res.end();return;}
    if(req.method !== 'POST'){res.writeHead(405);res.end();return;}
    try {
      let size=0,parts=[];for await(const chunk of req){size+=chunk.length;if(size>maxBytes){res.writeHead(413);res.end();return;}parts.push(chunk);}
      const message=JSON.parse(Buffer.concat(parts).toString('utf8'));
      if(!message || Array.isArray(message) || message.jsonrpc !== '2.0')throw new Error('Invalid MCP request');
      if(message.id === undefined){res.writeHead(202);res.end();return;}
      let result,error;
      if(message.method === 'initialize')result={protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'Prism action mailbox',version:'3.8.9'}};
      else if(message.method === 'tools/list')result={tools:tools.map(tool=>({name:tool.name,description:tool.description,inputSchema:tool.parameters}))};
      else if(message.method === 'tools/call') {
        const {name,arguments:args}=message.params||{};
        if(!allowed.has(name) || !args || typeof args !== 'object' || Array.isArray(args))error={code:-32602,message:'Tool is not available in this Prism turn.'};
        else if(captured)error={code:-32600,message:'This Prism model step already has a queued action.'};
        else {captured=true;onCalls([{name,arguments:args}]);result={content:[{type:'text',text:'Prism has received this action proposal. Host approval and execution occur after this turn; no tool has executed yet. End the turn now.'}]};}
      } else if(message.method === 'ping')result={};
      else error={code:-32601,message:'Unsupported MCP method'};
      res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({jsonrpc:'2.0',id:message.id,...(error?{error}:{result})}));
    }catch{if(!res.headersSent)res.writeHead(400);res.end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});server.unref();
  return {descriptor:{type:'http',name:'prism',url:'http://127.0.0.1:'+server.address().port+'/mcp',headers:[{name:'Authorization',value:'Bearer '+token}]},
    async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}


