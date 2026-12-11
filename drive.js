/* Optional Google Drive sync. Each person's data goes into a hidden app folder in their OWN Drive
   (scope drive.appdata: this app can see only its own files there, nothing else in their Drive). */
(()=>{
  const cfg=window.YARN_CONFIG||{};
  const SCOPE="https://www.googleapis.com/auth/drive.appdata";
  const API="https://www.googleapis.com/drive/v3/files",UP="https://www.googleapis.com/upload/drive/v3/files";
  const $=s=>document.querySelector(s);
  let saved={};try{saved=JSON.parse(localStorage.getItem("yarnDriveTok")||"{}")}catch(e){}
  let token=saved.t&&saved.e>Date.now()+60000?saved.t:null,exp=token?saved.e:0,busy=false,dirty=false,timer=null,applying=false,lastT=+localStorage.getItem("yarnDriveLastT")||0;
  const on=()=>localStorage.getItem("yarnDrive")==="on";
  const live=()=>!!(token&&Date.now()<exp-60000);let lastAuthTry=0;
  const pendSet=()=>{try{return new Set(JSON.parse(localStorage.getItem("yarnDrivePend")||"[]"))}catch(e){return new Set()}};
  const savePend=st=>{try{localStorage.setItem("yarnDrivePend",JSON.stringify([...st]))}catch(e){}};
  if(localStorage.getItem("yarnDrivePending")==="1"){const st=pendSet();st.add("?");savePend(st);localStorage.removeItem("yarnDrivePending")}
  const pending=()=>pendSet().size;
  const pad=n=>String(n).padStart(2,"0");
  function when(t){if(!t)return"";const d=new Date(t),n=new Date(),hm=pad(d.getHours())+":"+pad(d.getMinutes());const day=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
    const diff=Math.round((day(n)-day(d))/86400000);return(diff===0?"오늘 ":diff===1?"어제 ":`${d.getMonth()+1}월 ${d.getDate()}일 `)+hm}
  function idleText(){const n=pending(),w=when(lastT);if(n)return(live()?`올릴 기록 ${n}개, 곧 자동으로 올라가요.`:`올릴 기록 ${n}개 있어요. 구글 로그인이 끝나서, 화면을 한 번 누르면 다시 연결하고 자동으로 올려요.`)+(w?` (마지막으로 맞춘 때: ${w})`:"");return w?`✓ ${w}에 맞춤. 이 기기와 드라이브 내용이 같아요.`:"아직 동기화한 적 없어요."}
  const status=t=>{const e=$("#drvStatus");if(e)e.textContent=t;const b=$("#drvBtn");if(b)b.title=t};
  function loadGis(){return new Promise((res,rej)=>{if(window.google&&google.accounts&&google.accounts.oauth2)return res();const s=document.createElement("script");s.src="https://accounts.google.com/gsi/client";s.async=true;s.onload=()=>res();s.onerror=()=>rej(new Error("구글 로그인을 불러오지 못했어요"));document.head.append(s)})}
  async function getToken(){if(token&&Date.now()<exp-60000)return token;await loadGis();
    return new Promise((res,rej)=>{const tc=google.accounts.oauth2.initTokenClient({client_id:cfg.googleClientId,scope:SCOPE,
      callback:r=>{if(r.error)return rej(new Error(r.error_description||r.error));if(!google.accounts.oauth2.hasGrantedAllScopes(r,SCOPE))return rej(new Error("구글 로그인 때 '앱 데이터 보기/관리' 권한 체크가 빠졌어요. 다시 동기화를 눌러 체크해 주세요"));token=r.access_token;exp=Date.now()+(+r.expires_in||3600)*1000;try{localStorage.setItem("yarnDriveTok",JSON.stringify({t:token,e:exp}))}catch(e){}localStorage.setItem("yarnDrive","on");res(token)},
      error_callback:e=>rej(new Error(e&&e.type==="popup_closed"?"로그인 창을 닫았어요":e&&e.type==="popup_failed_to_open"?"로그인 창이 막혔어요. 브라우저 주소창의 팝업 차단을 풀어 주세요":"구글 로그인에 실패했어요"))});
      setTimeout(()=>rej(new Error(`구글 로그인이 끝나지 않았어요. 로그인 창에 오류가 보였다면 구글 설정의 '승인된 자바스크립트 원본'에 ${location.origin} 이 들어 있는지 확인해 주세요`)),90000);
      tc.requestAccessToken({prompt:""})})}
  async function api(url,opt={}){const ac=new AbortController(),to=setTimeout(()=>ac.abort(),60000);let r;try{r=await fetch(url,{...opt,signal:ac.signal,headers:{...(opt.headers||{}),Authorization:"Bearer "+token}})}catch(e){throw new Error(e&&e.name==="AbortError"?"드라이브 응답이 너무 늦어요. 인터넷 연결을 확인하고 다시 눌러 주세요":"드라이브에 연결하지 못했어요. 인터넷 연결을 확인해 주세요")}finally{clearTimeout(to)}if(r.status===401){token=null;localStorage.removeItem("yarnDriveTok");throw new Error("로그인이 만료됐어요. 화면을 한 번 누르면 다시 연결해요")}if(!r.ok){let why="";try{const j=await r.json();const e=j.error||{};why=(e.errors&&e.errors[0]&&e.errors[0].reason)||e.status||"";if(/accessNotConfigured|SERVICE_DISABLED/i.test(why+e.message))throw new Error("구글 클라우드에서 Google Drive API가 아직 켜져 있지 않아요 (켠 뒤 몇 분 걸릴 수 있어요)");if(/insufficient/i.test(why+e.message)){token=null;throw new Error("드라이브 권한이 부족해요. 다시 동기화를 눌러 권한을 체크해 주세요")}}catch(x){if(x.message&&!/JSON/.test(x.message))throw x}throw new Error("드라이브 오류 "+r.status+(why?" ("+why+")":""))}return r}
  async function list(){const out=[];let pt="";do{const r=await(await api(`${API}?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name)${pt?"&pageToken="+pt:""}`)).json();out.push(...r.files);pt=r.nextPageToken||""}while(pt);return out}
  async function create(name,blob){const fd=new FormData();fd.append("metadata",new Blob([JSON.stringify({name,parents:["appDataFolder"]})],{type:"application/json"}));fd.append("file",blob);return(await api(`${UP}?uploadType=multipart&fields=id`,{method:"POST",body:fd})).json()}
  async function overwrite(id,blob){return api(`${UP}/${id}?uploadType=media`,{method:"PATCH",body:blob})}
  async function sync(interactive){if(busy){dirty=true;return}if(!cfg.googleClientId)return;
    if(!interactive&&!live()){status(idleText());markBtn("need");return}
    busy=true;dirty=false;markBtn("busy");status("동기화 중… 올리고 받아오는 중이에요");const pendAtStart=pendSet();
    try{await getToken();await yarnStore.ready;
      const files=await list(),byName=new Map(files.map(f=>[f.name,f.id]));
      const NEW="My-yarn-list-data.json",OLD="data.json";let got=0;const rt={};
      for(const n of [OLD,NEW])if(byName.has(n)){const remote=await(await api(`${API}/${byName.get(n)}?alt=media`)).json();
        for(const[k,m]of Object.entries((remote&&remote.meta)||{}))rt[k]=Math.max(rt[k]||0,+m.t||0);
        applying=true;try{got+=await yarnStore.applyRemote(remote)}finally{applying=false}}
      const state=yarnStore.syncState();let sent=0;for(const[k,m]of Object.entries(state.meta||{}))if(!rt[k]||(+m.t||0)>rt[k])sent++;
      const body=new Blob([JSON.stringify(state)],{type:"application/json"});
      if(byName.has(NEW))await overwrite(byName.get(NEW),body);else await create(NEW,body);
      if(byName.has(OLD))await api(`${API}/${byName.get(OLD)}`,{method:"DELETE"});
      const local=new Set(yarnStore.blobIds());let up=0,down=0;
      for(const id of local)if(!byName.has("p-"+id)){const b=yarnStore.getBlob(id);if(b){await create("p-"+id,b);up++}}
      for(const[name,fid]of byName)if(name.startsWith("p-")&&!local.has(name.slice(2))){const b=await(await api(`${API}/${fid}?alt=media`)).blob();applying=true;try{await yarnStore.putBlob(name.slice(2),b)}finally{applying=false}down++}
      if(down)yarnStore.refresh();
      {const st=pendSet();pendAtStart.forEach(k=>st.delete(k));savePend(st)}lastT=Date.now();localStorage.setItem("yarnDriveLastT",String(lastT));
      const parts=[sent?`${sent}개 올림`:"",got?`${got}개 받아옴`:"",up||down?`사진 올림 ${up} · 받아옴 ${down}`:""].filter(Boolean);
      status(`✓ ${when(lastT)}에 맞춤 · ${parts.length?parts.join(" · "):"바뀐 것 없음"}`);markBtn("ok")}
    catch(e){status(e.message||"동기화하지 못했어요");markBtn("err")}
    busy=false;drawBar();if(dirty){clearTimeout(timer);timer=setTimeout(()=>sync(false),3000)}}
  // 로그인이 끝나 자동 동기화가 멈췄을 때 눈에 띄게 알려 주는 띠 (누르면 다시 연결)
  function drawBar(){let bar=$("#drvBar");const need=on()&&!live()&&!busy&&cfg.googleClientId&&(pending()>0||Date.now()-lastT>600000);
    if(!need){if(bar)bar.remove();return}
    if(!bar){bar=document.createElement("button");bar.type="button";bar.id="drvBar";bar.onclick=()=>{lastAuthTry=Date.now();sync(true)};const m=document.querySelector("main");m?m.before(bar):document.body.prepend(bar)}
    const n=pending();bar.innerHTML=n?`☁ 기록 ${n}개가 아직 안 올라갔어요 · <b>눌러서 다시 연결</b>`:`☁ 드라이브 연결이 쉬는 중이에요 · <b>눌러서 새 기록 받기</b>`}
  function markBtn(st){drawBar();const b=$("#drvBtn");if(!b)return;b.classList.toggle("hidden",!on());b.dataset.st=st;const n=st==="busy"||st==="err"?0:pending();b.classList.toggle("pend",n>0);b.textContent=st==="busy"?"☁ 맞추는 중":st==="err"?"☁ 오류":n?`☁ 올릴 ${n}개`:"☁ 동기화";b.title=n?`올릴 기록 ${n}개`:lastT?when(lastT)+"에 맞춤":"구글 드라이브 동기화"}
  function disconnect(){try{if(token&&window.google)google.accounts.oauth2.revoke(token,()=>{})}catch(e){}token=null;localStorage.removeItem("yarnDriveTok");localStorage.removeItem("yarnDrive");status("연결을 끊었어요. 이 기기의 데이터는 그대로 있어요.");markBtn("off");drawBox()}
  function drawBox(keep){const box=$("#drvBox");if(!box)return;box.classList.remove("hidden");
    $("#drvGo").textContent=on()?"지금 동기화":"구글로 로그인하고 동기화 켜기";$("#drvOff").classList.toggle("hidden",!on());
    if(!on())status("꺼져 있어요. 켜면 내 구글 드라이브의 숨김 앱 폴더에 데이터와 사진이 저장돼서 폰과 PC가 맞춰져요.");else if(!busy&&keep!==true)status(idleText())}
  window.addEventListener("DOMContentLoaded",()=>{if(!cfg.googleClientId)return;
    drawBox();markBtn(on()?"need":"off");if(on()&&token)setTimeout(()=>sync(false),1500);
    $("#drvGo").onclick=()=>sync(true).then(()=>drawBox(true));
    $("#drvOff").onclick=disconnect;
    $("#drvBtn").onclick=()=>sync(true);
    yarnStore.onChange(path=>{if(applying||!on())return;const st=pendSet();st.add(String(path||"?"));savePend(st);if(busy){dirty=true;return}
      markBtn(live()?"ok":"need");if($("#drvStatus")&&!busy)status(idleText());clearTimeout(timer);timer=setTimeout(()=>sync(false),3000)});
    // 자동 동기화: 화면을 다시 볼 때 받아오고, 숨기거나 닫을 때 바로 올리고, 열어 둔 동안 5분마다 맞춰요
    document.addEventListener("visibilitychange",()=>{if(!on()||!live())return;if(document.hidden){if(pending()){clearTimeout(timer);sync(false)}}else sync(false)});
    addEventListener("pagehide",()=>{if(on()&&live()&&pending()&&!busy){clearTimeout(timer);sync(false)}});
    setInterval(()=>{if(on()&&live()&&!document.hidden&&!busy)sync(false)},300000);
    setInterval(drawBar,60000);
    // 구글 로그인(1시간)이 끝나면: 다음에 화면을 누를 때 조용히 다시 연결 (이미 허락한 계정이면 창이 잠깐 떴다 닫혀요)
    if(on())loadGis().catch(()=>{});
    document.addEventListener("click",e=>{if(!on()||busy||live()||!cfg.googleClientId)return;if(e.target.closest("#drvBtn,#drvGo,#drvOff"))return;
      if(Date.now()-lastAuthTry<300000)return;if(!pending()&&Date.now()-lastT<600000)return;lastAuthTry=Date.now();sync(true)},true)});
})();
