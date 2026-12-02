/* My yarn List: on-device storage.
   Provides the same small API the app used on Claude (window.claude.use("db"|"assets"|"user")),
   but keeps every document and photo in this browser's IndexedDB. */
(()=>{
  const DBN="myyarnlist",VER=1;
  const docs=new Map(),meta=new Map(),blobs=new Map(),urls=new Map(),listeners=new Set(),changeHooks=new Set();
  let idb=null;
  const openDB=()=>new Promise((res,rej)=>{const r=indexedDB.open(DBN,VER);
    r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains("docs"))d.createObjectStore("docs");if(!d.objectStoreNames.contains("blobs"))d.createObjectStore("blobs");if(!d.objectStoreNames.contains("meta"))d.createObjectStore("meta")};
    r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
  const all=store=>new Promise((res,rej)=>{const out=[];const t=idb.transaction(store);const c=t.objectStore(store).openCursor();
    c.onsuccess=()=>{const cur=c.result;if(cur){out.push([cur.key,cur.value]);cur.continue()}else res(out)};c.onerror=()=>rej(c.error)});
  const put=(store,key,val)=>new Promise((res,rej)=>{const t=idb.transaction(store,"readwrite");const s=t.objectStore(store);val===undefined?s.delete(key):s.put(val,key);t.oncomplete=()=>res();t.onerror=()=>rej(t.error)});
  const clear=store=>new Promise((res,rej)=>{const t=idb.transaction(store,"readwrite");t.objectStore(store).clear();t.oncomplete=()=>res();t.onerror=()=>rej(t.error)});
  const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
  const colOf=p=>p.split("/")[0];
  function colSnap(name){const pre=name+"/",ds=[];for(const[p,v]of docs)if(p.startsWith(pre)&&!p.slice(pre.length).includes("/"))ds.push({id:p.slice(pre.length),data:()=>clone(v)});return{docs:ds,metadata:{fromCache:false}}}
  function docSnap(path){const v=docs.get(path);return{id:path.split("/").pop(),exists:v!==undefined,data:()=>clone(v)}}
  function emit(path){const c=colOf(path);for(const l of listeners){try{if(l.t==="c"&&l.n===c)l.cb(colSnap(c));else if(l.t==="d"&&l.p===path)l.cb(docSnap(path))}catch(e){console.error(e)}}changeHooks.forEach(f=>{try{f(path)}catch(e){}})}
  async function write(path,v,m){v=clone(v);if(v===undefined)docs.delete(path);else docs.set(path,v);m=m||{t:Date.now(),del:v===undefined};meta.set(path,m);emit(path);await put("docs",path,v);await put("meta",path,m)}
  function docRef(path){return{
    set:v=>write(path,v),
    update:async v=>{const cur=docs.get(path);if(cur===undefined)throw new Error("not-found");const n={...cur};for(const[k,x]of Object.entries(v)){if(x&&x.__delete__)delete n[k];else n[k]=x}return write(path,n)},
    delete:()=>write(path,undefined),
    onSnapshot(cb){const l={t:"d",p:path,cb};listeners.add(l);setTimeout(()=>cb(docSnap(path)));return()=>listeners.delete(l)}}}
  const db={collection:name=>({doc:id=>docRef(name+"/"+id),onSnapshot(cb){const l={t:"c",n:name,cb};listeners.add(l);setTimeout(()=>cb(colSnap(name)));return()=>listeners.delete(l)}}),doc:p=>docRef(p)};
  function setBlob(id,blob){blobs.set(id,blob);const old=urls.get(id);if(old)URL.revokeObjectURL(old);urls.set(id,URL.createObjectURL(blob))}
  const assets={async upload(blob){const id="b"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);setBlob(id,blob);await put("blobs",id,blob);changeHooks.forEach(f=>{try{f("_blob/"+id)}catch(e){}});return{id}}};
  const ready=(async()=>{idb=await openDB();for(const[k,v]of await all("docs"))docs.set(k,v);for(const[k,v]of await all("blobs"))setBlob(k,v);for(const[k,v]of await all("meta"))meta.set(k,v)})();
  window.photoSrc=id=>urls.get(id)||"";
  window.claude={use:async n=>{await ready;return n==="db"?db:n==="assets"?assets:n==="user"?{can:async()=>true}:null}};

  // ---- backup: export / import ----
  const toDataURL=b=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsDataURL(b)});
  const fromDataURL=async u=>(await fetch(u)).blob();
  async function snapshot(){await ready;const d={},b={};for(const[k,v]of docs)d[k]=clone(v);for(const[k,v]of blobs)b[k]=await toDataURL(v);return{app:"myyarnlist",version:1,exportedAt:new Date().toISOString(),docs:d,blobs:b}}
  async function restore(data,{merge=false}={}){await ready;if(!data||data.app!=="myyarnlist"||!data.docs)throw new Error("My yarn List 백업 파일이 아니에요");
    if(!merge){docs.clear();await clear("docs");for(const u of urls.values())URL.revokeObjectURL(u);urls.clear();blobs.clear();await clear("blobs")}
    if(!merge){meta.clear();await clear("meta")}
    const now=Date.now();for(const[k,v]of Object.entries(data.docs)){docs.set(k,v);await put("docs",k,v);const m={t:now,del:false};meta.set(k,m);await put("meta",k,m)}
    for(const[k,u]of Object.entries(data.blobs||{})){const bl=await fromDataURL(u);setBlob(k,bl);await put("blobs",k,bl)}
    const cols=new Set([...docs.keys()].map(colOf));for(const l of listeners){if(l.t==="c")l.cb(colSnap(l.n));else l.cb(docSnap(l.p))}cols;}
  // ---- sync helpers (used by drive.js) ----
  function syncState(){const d={},m={};for(const[k,v]of docs)d[k]=clone(v);for(const[k,v]of meta)m[k]=v;return{app:"myyarnlist",version:1,docs:d,meta:m}}
  async function applyRemote(r){if(!r||!r.meta)return 0;let n=0;
    for(const[k,rm]of Object.entries(r.meta)){const lm=meta.get(k);if(lm&&lm.t>=rm.t)continue;
      await write(k,rm.del?undefined:(r.docs||{})[k],rm);n++}
    return n}
  const refresh=()=>{for(const l of listeners){if(l.t==="c")l.cb(colSnap(l.n));else l.cb(docSnap(l.p))}};
  window.yarnStore={ready,refresh,syncState,applyRemote,snapshot,restore,onChange:f=>changeHooks.add(f),stats:()=>({docs:docs.size,photos:blobs.size}),
    blobIds:()=>[...blobs.keys()],getBlob:id=>blobs.get(id),putBlob:async(id,b)=>{setBlob(id,b);await put("blobs",id,b)}};
})();
