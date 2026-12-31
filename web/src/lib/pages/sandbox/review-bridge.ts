export type SandboxedReviewBridge = {
  nonce: string;
  token: string;
};

export function reviewBridgeScript(nonce: string, token: string): string {
  const safeToken = JSON.stringify(token);
  return `<script nonce="${nonce}">(function(){
var T=${safeToken},CH="conclave-review",PATH_RE=/^\\d{1,5}(?:\\.\\d{1,5}){0,63}$/,CMT_RE=/^cmt_[a-z0-9]+$/;
var root=document.getElementById("__conclave_root");
if(!root)return;
function pathOf(el){
  var parts=[],cur=el;
  while(cur&&cur!==root&&cur.parentElement){
    var idx=0,sib=cur.previousElementSibling;
    while(sib){idx++;sib=sib.previousElementSibling;}
    parts.unshift(String(idx));
    cur=cur.parentElement;
  }
  return cur===root&&parts.length?parts.join("."):"";
}
function byPath(path){
  if(!PATH_RE.test(path))return null;
  var cur=root,parts=path.split(".");
  for(var i=0;i<parts.length;i++){
    var n=Number(parts[i]);
    if(!cur||!cur.children||n<0||n>=cur.children.length)return null;
    cur=cur.children[n];
  }
  return cur;
}
root.addEventListener("click",function(ev){
  var el=ev.target&&ev.target.nodeType===1?ev.target:ev.target&&ev.target.parentElement;
  if(!el||!root.contains(el))return;
  if(el.tagName==="A")ev.preventDefault();
  var marked=el.closest&&el.closest("[data-conclave-cmt]");
  var sel=window.getSelection?String(window.getSelection()).trim():"";
  if(marked&&!sel){
    var cid=marked.getAttribute("data-conclave-cmt")||"";
    if(CMT_RE.test(cid)){
      window.parent.postMessage({channel:CH,token:T,type:"open_comment",commentId:cid},"*");
      return;
    }
  }
  var path=pathOf(el);
  if(!path||!PATH_RE.test(path))return;
  var quote=(sel||el.textContent||"").replace(/\\s+/g," ").trim().slice(0,300);
  window.parent.postMessage({channel:CH,token:T,type:"select",path:path,quote:quote},"*");
},true);
window.addEventListener("message",function(ev){
  if(ev.source!==window.parent)return;
  var d=ev.data;
  if(!d||typeof d!=="object"||d.channel!==CH||d.token!==T)return;
  if(d.type==="marks"&&Array.isArray(d.items)){
    var old=root.querySelectorAll("[data-conclave-cmt]");
    for(var i=0;i<old.length;i++){old[i].removeAttribute("data-conclave-cmt");old[i].classList.remove("__conclave_marked");}
    for(var j=0;j<d.items.length&&j<200;j++){
      var it=d.items[j];
      if(!it||typeof it.path!=="string"||typeof it.commentId!=="string"||!CMT_RE.test(it.commentId))continue;
      var node=byPath(it.path);
      if(node){node.setAttribute("data-conclave-cmt",it.commentId);node.classList.add("__conclave_marked");}
    }
  }else if(d.type==="focus"&&typeof d.path==="string"){
    var prev=root.querySelectorAll(".__conclave_focused");
    for(var k=0;k<prev.length;k++)prev[k].classList.remove("__conclave_focused");
    var target=byPath(d.path);
    if(target){target.classList.add("__conclave_focused");target.scrollIntoView({behavior:"smooth",block:"center"});}
  }
});
})();</script>`;
}
