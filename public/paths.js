'use strict';
(function(root){
  const Paths={
    parts(record,field='folder'){
      const provided=field==='path'?record.pathParts:record.folderParts;
      if(Array.isArray(provided)&&provided.every(x=>typeof x==='string'&&x.length>0))return [...provided];
      const raw=String(record[field]||'');
      // 旧章节缓存只有一层章节名，名称中的斜杠必须整体保留。
      if(raw.startsWith('章节/'))return ['章节',raw.slice('章节/'.length)].filter(Boolean);
      return raw.split('/').filter(Boolean);
    },
    key(parts){return JSON.stringify(parts);},
    equal(a,b){return a.length===b.length&&a.every((x,i)=>x===b[i]);},
    within(parts,parent){return parts.length>=parent.length&&parent.every((x,i)=>x===parts[i]);}
  };
  if(typeof module==='object'&&module.exports)module.exports=Paths;else root.XuexiPaths=Paths;
})(globalThis);
