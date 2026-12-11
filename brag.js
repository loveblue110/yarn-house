/* 자랑하기 (community) tab: Supabase for login, posts, likes, comments, friends.
   Only cards posted here go to the server; yarn lists etc. stay on the device. */
(()=>{
  const cfg=window.YARN_CONFIG||{};
  const $=s=>document.querySelector(s);
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const VIS={private:"나만 보기",friends:"친구 공개",public:"전체 공개"};
  let sb=null,me=null,myName="",isAdmin=false,reqN=0,loading=null,tab="feed",room=null,openC=new Set();
  // 지우거나 끊는 버튼은 한 번 더 눌러야 실행돼요 (3초 안에)
  function sure(t,ask){if(t.dataset.sure==="1")return true;const orig=t.textContent;t.dataset.sure="1";t.textContent=ask;t.classList.add("bsure");
    setTimeout(()=>{if(t.isConnected){t.dataset.sure="";t.textContent=orig;t.classList.remove("bsure")}},3000);return false}
  const toast=t=>window.appToast?window.appToast(t):console.log(t);
  const ago=t=>{const s=(Date.now()-new Date(t).getTime())/1000;if(s<60)return"방금";if(s<3600)return Math.floor(s/60)+"분 전";if(s<86400)return Math.floor(s/3600)+"시간 전";const d=new Date(t);return`${d.getMonth()+1}월 ${d.getDate()}일`};
  // 구글 테스트 사용자 화면: OAuth 앱이 있는 프로젝트로 바로 열기 (config 의 googleProjectId, 없으면 클라이언트 ID 앞 숫자 = 프로젝트 번호)
  const audUrl=()=>"https://console.cloud.google.com/auth/audience?project="+encodeURIComponent(cfg.googleProjectId||String(cfg.googleClientId||"").split("-")[0]);
  const roomLink=code=>location.origin+location.pathname+"#room-"+code;

  function load(){if(sb)return Promise.resolve(sb);if(loading)return loading;
    loading=new Promise((res,rej)=>{if(!cfg.supabaseUrl||!cfg.supabaseKey)return rej(new Error("자랑하기 서버가 아직 설정되지 않았어요"));
      const s=document.createElement("script");s.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
      s.onload=async()=>{sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseKey,{auth:{persistSession:true,detectSessionInUrl:true,flowType:"pkce"}});
        const{data}=await sb.auth.getSession();me=data.session&&data.session.user||null;
        sb.auth.onAuthStateChange((_e,ses)=>{const was=me&&me.id;me=ses&&ses.user||null;if((me&&me.id)!==was)afterLogin().then(render)});
        await afterLogin();res(sb)};
      s.onerror=()=>rej(new Error("자랑하기를 불러오지 못했어요. 인터넷 연결을 확인해 주세요"));document.head.append(s)});
    return loading}
  async function afterLogin(){if(!me)return;myName=(me.user_metadata&&(me.user_metadata.name||me.user_metadata.full_name))||"나";
    try{const{data}=await sb.from("profiles").select("name").eq("id",me.id);if(data&&data[0]&&data[0].name)myName=data[0].name}catch(e){}
    try{const{data}=await sb.rpc("is_admin");isAdmin=!!data}catch(e){isAdmin=false}if(isAdmin)await countReq();
    const pend=localStorage.getItem("bragRoom");if(pend){try{await sb.rpc("claim_room",{p_code:pend})}catch(e){}localStorage.removeItem("bragRoom")}}
  function login(){const code=room&&room.code;if(code)localStorage.setItem("bragRoom",code);
    sb.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+location.pathname+(code?"#room-"+code:"#brag")}})}

  // ---- data
  const imgUrl=path=>sb.storage.from("cards").getPublicUrl(path).data.publicUrl;
  async function names(ids){ids=[...new Set(ids)].filter(Boolean);if(!ids.length||!me)return{};const{data}=await sb.from("profiles").select("id,name,avatar").in("id",ids);const m={};(data||[]).forEach(p=>m[p.id]=p);return m}
  async function decorate(posts){if(!posts.length)return posts;const ids=posts.map(p=>p.id);
    const{data:cm}=await sb.from("comments").select("id,post_id,user_id,body,created_at").in("post_id",ids).order("created_at");
    const nm=await names([...posts.map(p=>p.owner),...(cm||[]).map(c=>c.user_id)]);
    return posts.map(p=>({...p,owner_name:(nm[p.owner]||{}).name||p.owner_name||"",      comments:(cm||[]).filter(c=>c.post_id===p.id).map(c=>({...c,user_name:(nm[c.user_id]||{}).name||""}))}))}
  async function feed(){const{data,error}=await sb.from("posts").select("*").neq("owner",me.id).neq("visibility","private").order("created_at",{ascending:false}).limit(60);if(error)throw error;return decorate(data||[])}
  async function mine(){const{data,error}=await sb.from("posts").select("*").eq("owner",me.id).order("created_at",{ascending:false});if(error)throw error;return decorate(data||[])}
  async function roomPosts(code){
    if(me){const{data:o}=await sb.rpc("claim_room",{p_code:code});if(!o)return{owner:null,posts:[]};
      const{data,error}=await sb.from("posts").select("*").eq("owner",o).neq("visibility","private").order("created_at",{ascending:false});if(error)throw error;
      const nm=await names([o]);return{owner:o,name:(nm[o]||{}).name||"",posts:await decorate(data||[])}}
    const{data,error}=await sb.rpc("room_posts",{p_code:code});if(error)throw error;const posts=(data||[]).map(p=>({...p,comments:null}));
    return{owner:posts[0]&&posts[0].owner,name:posts[0]&&posts[0].owner_name||"",posts}}
  async function friends(){const{data}=await sb.from("friendships").select("*");const rows=data||[];const nm=await names(rows.flatMap(r=>[r.requester,r.addressee]));
    return rows.map(r=>{const other=r.requester===me.id?r.addressee:r.requester;return{...r,other,other_name:(nm[other]||{}).name||"이름 없음",incoming:r.addressee===me.id}})}

  // ---- 드라이브 백업 사용 요청 (관리자만, ⚙ 설정 안에서 보여 줘요)
  async function countReq(){try{const{count}=await sb.from("sync_requests").select("id",{count:"exact",head:true}).eq("done",false);reqN=count||0}catch(e){reqN=0}
    const g=$("#setBtn");if(g)g.dataset.badge=reqN?String(reqN):""}
  async function reqList(){const{data,error}=await sb.from("sync_requests").select("*").order("done").order("created_at",{ascending:false}).limit(100);if(error)throw error;return data||[]}

  // ---- render
  function postHtml(p,opt={}){const fr=opt.fr||curFr,mineP=me&&p.owner===me.id,nL=p.like_count||0;
    const cs=p.comments,nC=cs?cs.length:(p.comment_count||0),open=openC.has(p.id);
    return`<article class="bpost" data-pid="${esc(p.id)}">
      <div class="bhead"><b>${esc(p.owner_name||(mineP?myName:""))}</b><span>${esc(ago(p.created_at))} · ${esc(VIS[p.visibility]||"")}</span>${mineP?`<button type="button" class="bmini" data-act="del">삭제</button>`:""}${!mineP&&fr?(!fr[p.owner]?`<button type="button" class="bmini bfreq" data-act="freq" data-uid="${esc(p.owner)}">+ 친구 신청</button>`:fr[p.owner]==="incoming"?`<button type="button" class="bmini bfreq" data-act="facc" data-uid="${esc(p.owner)}">친구 수락</button>`:fr[p.owner]==="pending"?`<i class="bchip bsent">신청함</i>`:""):""}</div>
      <img src="${esc(imgUrl(p.image_path))}" alt="${esc(p.title)}" loading="lazy" data-act="zoom">
      ${p.title||p.caption?`<div class="bcap">${p.title?`<b>${esc(p.title)}</b> `:""}${esc(p.caption)}</div>`:""}
      <div class="bacts"><button type="button" class="blike" data-act="like" aria-label="좋아요">♥ <b>${nL}</b></button><button type="button" class="bmini" data-act="cm">💬 댓글 ${nC}</button>${mineP?`<select data-act="vis" aria-label="공개 범위">${Object.entries(VIS).map(([k,v])=>`<option value="${k}" ${k===p.visibility?"selected":""}>${v}</option>`).join("")}</select>`:""}</div>
      ${open?`<div class="bcm">${cs?cs.map(c=>`<div class="bc"><b>${esc(c.user_name)}</b> ${esc(c.body)} <small>${esc(ago(c.created_at))}</small>${me&&(c.user_id===me.id||mineP)?`<button type="button" class="bx" data-act="cdel" data-cid="${esc(c.id)}" aria-label="댓글 지우기">×</button>`:""}</div>`).join("")||'<div class="hint">아직 댓글이 없어요</div>':'<div class="hint">불러오는 중…</div>'}
        ${me?`<form class="bcf" data-act="cadd"><input name="body" maxlength="500" placeholder="댓글 달기" aria-label="댓글"><button class="btn">등록</button></form>`:`<button type="button" class="btn ghost" data-act="login">구글로 로그인하고 댓글 달기</button>`}</div>`:""}
    </article>`}
  let cache=[],curFr=null;
  async function render(){const box=$("#brag");if(!box)return;
    if(!cfg.supabaseUrl){box.innerHTML='<div class="empty"><h2>자랑하기 준비 중이에요</h2></div>';return}
    box.innerHTML='<div class="hint">불러오는 중…</div>';curFr=null;
    try{await load()}catch(e){box.innerHTML=`<div class="empty"><h2>${esc(e.message)}</h2></div>`;return}
    try{
      if(room){const r=await roomPosts(room.code);cache=r.posts;
        let fr="";if(me&&r.owner&&r.owner!==me.id){const f=(await friends()).find(x=>x.other===r.owner);fr=f?(f.status==="accepted"?'<span class="bchip">친구예요</span>':'<span class="bchip">친구 신청함</span>'):`<button type="button" class="btn" data-act="freq" data-uid="${esc(r.owner)}">친구 신청</button>`}
        box.innerHTML=`<div class="bbar"><span class="roomlogo"><img src="icon-192.png" alt="">My yarn List</span><h2>${esc(r.name||"")}님의 자랑방</h2>${fr}${me?"":`<button type="button" class="btn" data-act="login">구글로 로그인</button>`}<button type="button" class="btn ghost" data-act="leave">내 앱으로</button></div>
          ${r.owner?"":'<div class="empty"><h2>링크가 바뀌었거나 없는 자랑방이에요</h2></div>'}<div class="bgrid">${cache.map(p=>postHtml(p)).join("")}</div>`;return}
      if(!me){box.innerHTML='<div class="empty"><h2>친구들과 작품을 자랑해요</h2><p>구글로 로그인하면 작품 카드를 올리고, 친구 글에 좋아요와 댓글을 달 수 있어요.</p><button type="button" class="btn" data-act="login">구글로 로그인</button></div>';return}
      const tabs=`<div class="chips bt"><button class="chip" data-tab="feed" aria-pressed="${tab==="feed"}">친구 소식</button><button class="chip" data-tab="mine" aria-pressed="${tab==="mine"}">내 자랑방</button><button class="chip" data-tab="friends" aria-pressed="${tab==="friends"}">친구</button><span class="bme"><b>${esc(myName)}</b> · <button type="button" class="bmini" data-act="rename">이름 바꾸기</button> <button type="button" class="bmini" data-act="logout">로그아웃</button></span></div>`;
      if(tab==="friends"){const fs=await friends();const inc=fs.filter(f=>f.status==="pending"&&f.incoming),out=fs.filter(f=>f.status==="pending"&&!f.incoming),ok=fs.filter(f=>f.status==="accepted");
        const{data:fcode}=await sb.rpc("my_friend_code");
        box.innerHTML=tabs+`<section class="panel blink bcode"><div><b>내 친구 코드</b><span class="hint">이 코드를 알려 주면 링크 없이도 친구 신청을 받을 수 있어요.</span></div><input readonly value="${esc(fcode||"")}" aria-label="내 친구 코드" class="fcode"><button type="button" class="btn" data-act="copy">코드 복사</button>
          <form class="bfcode" data-act="fcode"><input name="code" maxlength="6" placeholder="친구 코드 6자리" aria-label="친구 코드" autocomplete="off" autocapitalize="characters"><button class="btn">친구 신청</button></form></section>
          <section class="panel bfr"><h3>친구 신청 ${inc.length}</h3>${inc.map(f=>`<div class="brow"><b>${esc(f.other_name)}</b><button type="button" class="btn" data-act="facc" data-uid="${esc(f.other)}">수락</button><button type="button" class="btn ghost" data-act="fdel" data-uid="${esc(f.other)}">거절</button></div>`).join("")||'<div class="hint">받은 신청이 없어요</div>'}
          <h3>친구 ${ok.length}</h3>${ok.map(f=>`<div class="brow"><b>${esc(f.other_name)}</b><button type="button" class="bmini" data-act="fdel" data-uid="${esc(f.other)}">친구 끊기</button></div>`).join("")||'<div class="hint">아직 친구가 없어요. 내 친구 코드나 자랑방 링크를 알려 주고 친구 신청을 받아 보세요.</div>'}
          ${out.length?`<h3>보낸 신청</h3>${out.map(f=>`<div class="brow"><b>${esc(f.other_name)}</b><span class="hint">기다리는 중</span><button type="button" class="bmini" data-act="fdel" data-uid="${esc(f.other)}">취소</button></div>`).join("")}`:""}</section>`;return}
      cache=tab==="mine"?await mine():await feed();let fr=null;if(tab==="feed"){fr={};(await friends()).forEach(f=>fr[f.other]=f.status==="pending"&&f.incoming?"incoming":f.status)}curFr=fr;
      let head="";if(tab==="mine"){const{data:code}=await sb.rpc("my_share_code");
        head=`<section class="panel blink"><div><b>내 자랑방 링크</b><span class="hint">이 링크를 받은 사람은 로그인 없이도 친구 공개 글을 볼 수 있어요.</span></div><input readonly value="${esc(code?roomLink(code):"")}" aria-label="내 자랑방 링크"><button type="button" class="btn" data-act="copy">링크 복사</button><button type="button" class="bmini" data-act="reset">링크 새로 만들기</button></section>`}
      box.innerHTML=tabs+head+(cache.length?`<div class="bgrid">${cache.map(p=>postHtml(p,{fr})).join("")}</div>`:`<div class="empty"><h2>${tab==="mine"?"아직 올린 자랑이 없어요":"아직 친구 소식이 없어요"}</h2><p>${tab==="mine"?"작품 고치기 → 📤 카드 공유 → <b>자랑하기에 올리기</b>로 올릴 수 있어요.":"친구를 맺거나 누군가 전체 공개로 올리면 여기에 보여요."}</p></div>`)}
    catch(e){box.innerHTML=`<div class="empty"><h2>불러오지 못했어요</h2><p>${esc(e.message||e)}</p></div>`}}

  async function act(e){const t=e.target.closest("[data-act],[data-tab]");if(!t)return;
    if(t.dataset.tab){tab=t.dataset.tab;render();return}
    const a=t.dataset.act,art=t.closest("[data-pid]"),pid=art&&art.dataset.pid,p=cache.find(x=>x.id===pid);
    try{
      if(a==="login")return login();
      if(a==="rename"){const sp=t.closest(".bme");sp.outerHTML=`<form class="bme bname" data-act="nsave"><input name="nm" maxlength="20" value="${esc(myName)}" aria-label="표시할 이름" required><button class="btn">저장</button><button type="button" class="bmini" data-act="ncancel">취소</button></form>`;const i=document.querySelector("#brag .bname input");i.focus();i.select();return}
      if(a==="ncancel"){render();return}
      if(a==="logout"){await sb.auth.signOut();me=null;isAdmin=false;reqN=0;render();return}
      if(a==="leave"){room=null;history.replaceState(null,"",location.pathname+location.search);document.body.classList.remove("roomonly");render();return}
      if(a==="zoom"&&window.appZoom)return window.appZoom(t.src,p&&p.title||"");
      if(a==="copy"){const inp=t.parentElement.querySelector("input");try{await navigator.clipboard.writeText(inp.value);toast(inp.classList.contains("fcode")?"친구 코드를 복사했어요":"링크를 복사했어요. 카톡으로 보내 보세요")}catch(_){inp.select();toast("링크를 길게 눌러 복사해 주세요")}return}
      if(a==="reset"){if(t.dataset.sure!=="1"){t.dataset.sure="1";t.textContent="예전 링크가 막혀요. 바꿀까요?";setTimeout(()=>{t.dataset.sure="";t.textContent="링크 새로 만들기"},4000);return}await sb.rpc("reset_share_code");toast("새 링크를 만들었어요");render();return}
      if(a==="like"){if(!p)return;p.like_count=(p.like_count||0)+1;const b=t.closest(".blike");b.querySelector("b").textContent=p.like_count;b.classList.remove("pop");void b.offsetWidth;b.classList.add("pop");
        const{data:n,error}=await sb.rpc("add_like",{pid,p_code:room&&room.code||null});if(error){p.like_count--;b.querySelector("b").textContent=p.like_count;throw error}
        if(typeof n==="number"&&n>=p.like_count){p.like_count=n;b.querySelector("b").textContent=n}return}
      if(!me&&["cadd","freq"].includes(a)){toast("구글로 로그인하면 할 수 있어요");return login()}
      if(a==="cm"){openC.has(pid)?openC.delete(pid):openC.add(pid);if(p&&!p.comments&&room){const{data}=await sb.rpc("room_comments",{p_code:room.code,pid});p.comments=data||[]}redraw(pid);return}
      if(a==="cdel"){if(!sure(t,"지울까요?"))return;await sb.from("comments").delete().eq("id",t.dataset.cid);await refresh(pid);return}
      if(a==="del"){if(!sure(t,"정말 삭제?"))return;
        await sb.from("posts").delete().eq("id",pid);await sb.storage.from("cards").remove([p.image_path]);toast("자랑을 지웠어요");render();return}
      if(a==="freq"){await sb.from("friendships").insert({requester:me.id,addressee:t.dataset.uid});toast("친구 신청을 보냈어요");render();return}
      if(a==="facc"){await sb.from("friendships").update({status:"accepted"}).eq("requester",t.dataset.uid).eq("addressee",me.id);toast("친구가 됐어요");render();return}
      if(a==="fdel"){const lb=t.textContent.trim();if(!sure(t,lb==="친구 끊기"?"정말 끊을까요?":lb==="거절"?"정말 거절할까요?":"정말 취소할까요?"))return;const u=t.dataset.uid;await sb.from("friendships").delete().or(`and(requester.eq.${me.id},addressee.eq.${u}),and(requester.eq.${u},addressee.eq.${me.id})`);render();return}
    }catch(err){toast("하지 못했어요: "+(err.message||err))}}
  async function refresh(pid){const p=cache.find(x=>x.id===pid);if(!p)return;const[d]=await decorate([p]);Object.assign(p,d);redraw(pid)}
  function redraw(pid){const el=document.querySelector(`#brag [data-pid="${CSS.escape(pid)}"]`),p=cache.find(x=>x.id===pid);if(el&&p)el.outerHTML=postHtml(p)}
  document.addEventListener("click",e=>{if(e.target.closest("#brag"))act(e)});
  document.addEventListener("change",async e=>{const s=e.target.closest('#brag [data-act="vis"]');if(!s)return;const pid=s.closest("[data-pid]").dataset.pid;
    const{error}=await sb.from("posts").update({visibility:s.value}).eq("id",pid);toast(error?"바꾸지 못했어요":"공개 범위를 "+VIS[s.value]+"(으)로 바꿨어요");const p=cache.find(x=>x.id===pid);if(p&&!error)p.visibility=s.value});
  document.addEventListener("submit",async e=>{const nf=e.target.closest('#brag [data-act="nsave"]');if(nf){e.preventDefault();const nm=nf.nm.value.trim().slice(0,20);if(!nm)return;
    const{error}=await sb.from("profiles").update({name:nm}).eq("id",me.id);if(error){toast("이름을 바꾸지 못했어요");return}myName=nm;toast("이제 ‘"+nm+"’(으)로 보여요");render();return}
    const fc=e.target.closest('#brag [data-act="fcode"]');if(fc){e.preventDefault();const code=fc.code.value.trim();if(!code)return;
      const{data,error}=await sb.rpc("friend_request_by_code",{p_code:code});if(error){toast(error.message||"신청하지 못했어요");return}
      const nm=(data&&data.name)||"친구";toast({sent:nm+"님에게 친구 신청을 보냈어요",accepted:nm+"님과 친구가 됐어요",already:nm+"님과는 이미 친구예요",pending:nm+"님에게 이미 신청했어요"}[data&&data.result]||"신청했어요");render();return}
    const f=e.target.closest('#brag [data-act="cadd"]');if(!f)return;e.preventDefault();const body=f.body.value.trim();if(!body)return;const pid=f.closest("[data-pid]").dataset.pid;
    const{error}=await sb.from("comments").insert({post_id:pid,user_id:me.id,body});if(error){toast("댓글을 달지 못했어요");return}await refresh(pid)});


  window.reqAdminRender=async()=>{const box=$("#reqAdmin");if(!box)return;const dlg=$("#setdlg");const off=()=>{box.classList.add("hidden");if(dlg)dlg.classList.remove("isadmin")};
    try{if(!sb){if(!Object.keys(localStorage).some(k=>/^sb-.*-auth-token$/.test(k)))return off();await load()}if(!me||!isAdmin)return off();
      const rs=await reqList();box.innerHTML=`<h3>드라이브 백업 사용 요청 (관리자)</h3><p class="hint">요청마다 "복사하고 테스트 사용자 열기"를 누르면 메일이 복사되고 구글 테스트 사용자 화면이 열려요. "+ Add users"(사용자 추가)에 붙여넣고 저장한 뒤 여기서 "추가함"을 눌러 주세요. <a href="${esc(audUrl())}" target="_blank" rel="noopener">테스트 사용자 화면 열기</a></p>
          ${rs.map(r=>`<div class="brow breq${r.done?" done":""}" data-rid="${esc(r.id)}"><div><b>${esc(r.name)}</b> <span class="hint">${esc(ago(r.created_at))}</span><br><code>${esc(r.email)}</code>${r.memo?`<br><span class="hint">${esc(r.memo)}</span>`:""}</div>
            <button type="button" class="bmini" data-act="rcopy" data-mail="${esc(r.email)}">메일 복사</button><button type="button" class="bmini" data-act="rgo" data-mail="${esc(r.email)}">복사하고 테스트 사용자 열기 ↗</button>${r.done?'<span class="bchip">추가함</span>':`<button type="button" class="btn" data-act="rdone">추가함</button>`}<button type="button" class="bmini" data-act="rdel">지우기</button></div>`).join("")||'<div class="hint">아직 신청이 없어요</div>'}`;box.classList.remove("hidden");if(dlg)dlg.classList.add("isadmin")}catch(e){}};
  document.addEventListener("click",async e=>{const t=e.target.closest("#reqAdmin [data-act]");if(!t)return;const a=t.dataset.act;
    try{
      if(a==="rgo"){const w=window.open(audUrl(),"_blank","noopener");try{await navigator.clipboard.writeText(t.dataset.mail);toast("메일을 복사했어요. 열린 화면에서 '사용자 추가'를 누르고 붙여넣어 주세요")}catch(_){toast(t.dataset.mail)}return}
      if(a==="rcopy"){try{await navigator.clipboard.writeText(t.dataset.mail);toast("메일을 복사했어요")}catch(_){toast(t.dataset.mail)}return}
      if(a==="rdone"||a==="rdel"){const rid=t.closest("[data-rid]").dataset.rid;
        if(a==="rdel"&&!sure(t,"정말 지울까요?"))return;
        const{error}=a==="rdone"?await sb.from("sync_requests").update({done:true}).eq("id",rid):await sb.from("sync_requests").delete().eq("id",rid);if(error)throw error;await countReq();await window.reqAdminRender();return}
    }catch(err){toast("하지 못했어요: "+(err.message||err))}});
  // ---- public API used by index.html
  window.syncRequest=async(name,email,memo)=>{await load();const{error}=await sb.from("sync_requests").insert({name,email,memo:memo||""});if(error)throw error};
  // 앱을 열 때, 예전에 로그인해 둔 적이 있으면 조용히 확인해서 관리자에게 새 신청을 알려 줘요
  window.bragBoot=async()=>{try{if(!Object.keys(localStorage).some(k=>/^sb-.*-auth-token$/.test(k)))return;await load();if(isAdmin&&reqN)toast(`새 드라이브 백업 사용 요청이 ${reqN}개 있어요 (⚙ 설정에서 볼 수 있어요)`)}catch(e){}};
  window.bragShow=()=>{const m=location.hash.match(/^#room-([0-9a-f]{6,40})$/i);room=m?{code:m[1]}:null;render()};
  window.bragWantsView=()=>/^#(room-|brag$|access_token=)/.test(location.hash)||/[?&]code=/.test(location.search);
  window.bragPost=async(blob,title,caption,vis)=>{await load();if(!me){login();return false}
    const path=`${me.id}/${Date.now().toString(36)}${Math.random().toString(36).slice(2,8)}.png`;
    const up=await sb.storage.from("cards").upload(path,blob,{contentType:"image/png"});if(up.error)throw up.error;
    const{error}=await sb.from("posts").insert({owner:me.id,image_path:path,title:title||"",caption:caption||"",visibility:vis||"friends"});if(error){await sb.storage.from("cards").remove([path]);throw error}
    tab="mine";return true};
})();
