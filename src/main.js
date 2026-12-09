import './style.css'
import './style-redesign.css'

const icons={spark:'✦',book:'▤',users:'♧',cloud:'☁',arrow:'↗'}
const seed=[{id:'demo1',name:'김서윤',number:'20314',email:'seoyun@school.kr',initial:'기후 변화가 우리 생활에 어떤 영향을 줄까?',revised:'기후 변화가 지역의 물 순환과 농업 방식에 어떤 영향을 주며, 공동체는 이에 어떻게 대응해야 할까?',score:48,score2:82,type:'개념적 질문',type2:'개념적 질문',status:'수정 완료',time:'방금 전'},{id:'demo2',name:'이도윤',number:'20408',email:'doyun@school.kr',initial:'광합성은 무엇인가?',revised:'식물은 빛 에너지를 생태계의 에너지 흐름으로 어떻게 전환할까?',score:26,score2:74,type:'사실적 질문',type2:'개념적 질문',status:'탐구 중',time:'3분 전'},{id:'demo3',name:'박하린',number:'20322',email:'harin@school.kr',initial:'도시 개발은 누구에게 이로운가?',revised:'도시 개발의 이익과 부담은 사회 집단에 따라 어떻게 다르게 분배되며, 공정한 개발의 기준은 무엇일까?',score:71,score2:91,type:'논쟁적 질문',type2:'논쟁적 질문',status:'수정 완료',time:'8분 전'}]
const read=()=>{try{return JSON.parse(localStorage.getItem('inquiryStudents'))||seed}catch{return seed}}
const draftSaveTimers=new Map()
const write=(x,{immediate=false}={})=>{localStorage.setItem('inquiryStudents',JSON.stringify(x));if(firestore&&user?.uid){const {db,api}=firestore;const record=x.find(s=>s.uid===user.uid);if(record){const payload={...record,uid:user.uid};clearTimeout(draftSaveTimers.get(user.uid));const save=()=>api.setDoc(api.doc(db,'classroomStudents',user.uid),payload,{merge:true}).catch(()=>{cloudState='error'});if(immediate)save();else draftSaveTimers.set(user.uid,setTimeout(save,500))}}}
let students=read(), user=null, activeTab='overview', docNames=[], criteria={subject:'과학',unit:'기후와 우리 생활',achievement:'',concept:'변화 · 관계 · 지속 가능성',idea:'',essential:'변화는 우리 삶과 환경을 어떻게 바꿀까요?'}
let firestore=null, cloudState='demo', cloudUnsub=null, teacherEmails=['airwalk9854@gmail.com'], questionExamples=null, questionExamplesKey='', questionExamplesPending=null, demoMode=false
const app=document.querySelector('#app')
async function apiFetch(url,options={}){const {getFirebaseIdToken}=await import('./firebase-client.js');const token=await getFirebaseIdToken();const headers=new Headers(options.headers||{});headers.set('authorization','Bearer '+token);return fetch(url,{...options,headers,signal:options.signal||AbortSignal.timeout(90000)})}
async function readApiResponse(response){const body=await response.text();if(!body.trim())return {error:'API 서버에서 빈 응답을 받았습니다. npm run dev로 앱과 API 서버를 함께 실행한 뒤 다시 시도해 주세요.'};try{return JSON.parse(body)}catch{return {error:'API 서버가 JSON이 아닌 응답을 반환했습니다. 서버 실행 상태를 확인해 주세요.'}}}
async function loadCurriculumForAnalysis(){if(firestore){const {db,api}=firestore;const snapshot=await api.getDoc(api.doc(db,'classroomSettings','curriculum'));if(!snapshot.exists())throw new Error('교사가 과목·단원과 성취기준을 먼저 저장해야 분석할 수 있습니다.');criteria={...criteria,...snapshot.data()};localStorage.setItem('inquiryCriteria',JSON.stringify(criteria))}return {...criteria}}
function updateStudentCurriculumView(){const labels={classLabel:`${criteria.subject||'과목 미설정'} · ${criteria.unit||'단원 미설정'}`,unitLabel:criteria.unit||'단원 미설정',conceptLabel:criteria.concept||'핵심 개념 미설정',essentialLabel:criteria.essential||'핵심 질문 미설정'};for(const [id,value] of Object.entries(labels)){const element=document.getElementById(id);if(element)element.textContent=value}if(document.querySelector('.student-app'))loadQuestionTypeExamples()}
function login(){app.innerHTML=`<main class="login-screen"><div class="login-left"><div class="brand"><span class="brand-mark">${icons.spark}</span> 질문의 발견</div><div class="login-copy"><h1>좋은 질문은<br><em>깊은 배움</em>의 시작입니다.</h1><p>질문을 탐구 가능한 개념적 질문으로 발전시키며<br>생각의 깊이를 넓혀 보세요.</p><div class="orbit"><div class="orbit-ring"></div><div class="orbit-core">?</div><span class="orbit-chip chip-a">관계 찾기</span><span class="orbit-chip chip-b">의미 탐구</span><span class="orbit-chip chip-c">생각 확장</span></div></div><div class="login-foot">개념 기반 탐구 학습 · 질문 분석과 피드백</div></div><section class="login-right"><div class="login-card"><div class="mobile-brand"><span class="brand-mark">✦</span> 질문의 발견</div><span class="eyebrow">WELCOME, LEARNER</span><h2>배움의 여정을 시작해요</h2><p class="muted">학교 계정으로 로그인하고 질문을 남겨 보세요.</p><button class="google-btn" id="googleLogin"><span class="google-g">G</span> Google 계정으로 계속하기 <span class="btn-arrow">↗</span></button><div class="secure-note"><span>◉</span> 로그인 정보는 수업 활동 기록에 사용됩니다.</div><div class="divider"><span>또는</span></div><button id="demoLogin" class="demo-btn">학생으로 로그인 <span>→</span></button><div class="teacher-access"><div><b>선생님이신가요?</b><small>수업과 학생 질문을 관리해 보세요.</small></div><button id="teacherOpen">교사용 대시보드 <span>↗</span></button></div><div class="login-legal">계속하면 학교 수업 활동 기록에 동의한 것으로 간주됩니다.</div></div></section></main>`
async function authenticate(requireTeacher=false){try{const {googleSignIn,isTeacherAccount}=await import('./firebase-client.js');const account=await googleSignIn();const isTeacher=await isTeacherAccount(account.email);if(requireTeacher&&!isTeacher)alert('이 계정은 학생으로 로그인됩니다.');if(!isTeacher){let profile=JSON.parse(localStorage.getItem('studentProfile:'+account.uid)||'null');if(!profile){const name=prompt('학생 이름을 입력해 주세요.',account.displayName||'학생');const number=prompt('학번을 입력해 주세요.');profile={name:name?.trim()||account.displayName||'학생',number:number?.trim()||account.uid.slice(0,6)};localStorage.setItem('studentProfile:'+account.uid,JSON.stringify(profile))}user={uid:account.uid,email:account.email,...profile}}else user={uid:account.uid,email:account.email,name:account.displayName||'교사',number:'교사'};demoMode=false;await connectFirestore(user);if(isTeacher)teacher();else enterStudent()}catch(error){console.error(error);alert(error.message||'Google 로그인에 실패했습니다. Firebase 설정과 Authentication 설정을 확인해 주세요.')}}
function enterDemo(teacherView=false){demoMode=true;firestore=null;cloudUnsub=null;cloudState='demo';if(teacherView){user={uid:'demo-teacher',email:'demo@local',name:'데모',number:'교사'};teacher()}else{user={uid:'demo-student',email:'demo@local',name:'김서윤',number:'20314'};enterStudent()}}
document.querySelector('#googleLogin').onclick=()=>authenticate();document.querySelector('#demoLogin').onclick=()=>enterDemo();document.querySelector('#teacherOpen').onclick=()=>enterDemo(true)}
function enterStudent(){const known=students.find(s=>s.uid===user.uid);if(known)Object.assign(user,known);else{const profile=JSON.parse(localStorage.getItem('studentProfile:'+user.uid)||'{}');user.name=profile.name||user.name;user.number=profile.number||user.number}student()}
function student(){const record=students.find(s=>s.uid===user.uid)||{};app.innerHTML=`<div class="student-app"><header class="topbar"><div class="brand"><span class="brand-mark">✦</span> 질문의 발견 <span class="brand-divider"></span><small>학습 공간</small></div><div class="top-actions"><span class="class-pill"><i></i><span id="classLabel">${criteria.subject||'과목 미설정'} · ${criteria.unit||'단원 미설정'}</span></span><button class="avatar">${user.name[0]}</button><span class="user-label">${user.name}<small>${user.number}</small></span><button class="icon-btn" id="logout" title="로그아웃">↪</button></div></header><main class="student-layout"><aside class="student-side"><span class="side-caption">MY INQUIRY</span><div class="side-item selected"><span>✦</span> 나의 탐구 질문</div><div class="side-mini"><span>01</span> 첫 질문 만들기</div><div class="side-mini"><span>02</span> 질문 유형 살펴보기</div><div class="side-mini"><span>03</span> AI 피드백 받기</div><div class="side-mini"><span>04</span> 질문 발전시키기</div><div class="side-bottom"><div class="tip-icon">✧</div><b>질문은 정답이 아니라<br>생각의 출발점이에요.</b><p>궁금한 점을 솔직하게 적어 보세요.</p></div></aside><section class="workspace"><div class="welcome-row"><div><div class="breadcrumb">나의 학습 공간 <span>/</span> 질문 탐구</div><h1>안녕하세요, ${user.name} 학생 <span>✦</span></h1><p>질문을 통해 개념을 연결하고, 더 깊은 탐구로 나아가 봅시다.</p></div><div class="save-state"><span class="pulse"></span> 자동 저장됨</div></div><div class="stepper"><div class="step active"><b>01</b><span>첫 질문 만들기</span></div><div class="step-line"></div><div class="step"><b>02</b><span>질문 유형 살펴보기</span></div><div class="step-line"></div><div class="step"><b>03</b><span>AI 피드백 받기</span></div><div class="step-line"></div><div class="step"><b>04</b><span>질문 발전시키기</span></div></div><div class="content-grid"><div class="main-column"><section class="panel question-panel"><div class="panel-heading"><div><span class="step-tag">STEP 01</span><h2>지금 떠오르는 질문을 적어 보세요</h2><p>완벽하지 않아도 괜찮아요. 작은 호기심에서 시작해요.</p></div><span class="panel-icon">✎</span></div><label class="field-label" for="initialQuestion">나의 탐구 질문</label><textarea id="initialQuestion" placeholder="예: 기후 변화는 우리 지역의 생태계에 어떤 영향을 줄까?">${record.initial||''}</textarea><div class="field-footer"><span>무엇이 궁금한지 편하게 적어 주세요.</span><span id="charCount">0 / 300</span></div><button class="primary-btn" id="analyze">질문 분석하기 <span>↗</span></button></section><section class="guide-panel"><div class="guide-head"><div><span class="step-tag">STEP 02</span><h2>질문에도 여러 가지 결이 있어요</h2><p>내 질문은 어떤 질문에 가까운지 살펴보세요.</p></div><span class="guide-spark">✧</span></div><div class="type-cards"><article><span class="type-num">01</span><div class="type-icon fact">◎</div><b>사실적 질문</b><p>정보를 찾아 답을 확인할 수 있는 질문</p><small>누가 · 무엇을 · 언제 · 어디서</small></article><article><span class="type-num">02</span><div class="type-icon concept">⌘</div><b>개념적 질문</b><p>개념 사이의 관계와 원리를 탐구하는 질문</p><small>어떻게 · 왜 · 어떤 관계</small></article><article><span class="type-num">03</span><div class="type-icon debate">◈</div><b>논쟁적 질문</b><p>관점과 가치에 따라 답이 달라지는 질문</p><small>어떠해야 할까 · 옳은가</small></article></div></section><section class="feedback-panel" id="feedbackPanel"><div class="feedback-empty"><span>✦</span><b>질문 분석을 기다리고 있어요</b><p>첫 질문을 입력하고 분석하기를 눌러 주세요.</p></div></section><section class="panel revise-panel"><div class="panel-heading"><div><span class="step-tag">STEP 04</span><h2>피드백을 참고해 질문을 발전시켜요</h2><p>제안 중 마음에 드는 부분을 골라 나만의 질문으로 수정해 보세요.</p></div><span class="panel-icon">↗</span></div><label class="field-label" for="revisedQuestion">수정한 탐구 질문</label><textarea id="revisedQuestion" placeholder="피드백을 참고해 수정한 질문을 적어 주세요.">${record.revised||''}</textarea><div class="field-footer"><span>나만의 표현으로 질문을 다듬어 보세요.</span><span id="revCount">0 / 300</span></div><button class="outline-btn" id="submitRevision">수정 질문 제출하고 다시 분석하기 <span>↗</span></button><div id="secondFeedback"></div></section></div><aside class="right-column"><div class="concept-card"><div class="concept-top"><span>THIS WEEK'S INQUIRY</span><span class="live-dot">● 수업 중</span></div><h3 id="unitLabel">${criteria.unit||'단원 미설정'}</h3><div class="concept-rule"></div><div class="concept-meta"><span>핵심 개념</span><b id="conceptLabel">${criteria.concept||'핵심 개념 미설정'}</b></div><div class="concept-meta"><span>핵심 질문</span><b id="essentialLabel">${criteria.essential||'핵심 질문 미설정'}</b></div><div class="concept-art"><span>◌</span><span>✳</span><span>↗</span></div></div><div class="score-card"><div class="mini-heading"><span>MY PROGRESS</span><span class="tiny-spark">✦</span></div><h3>질문의 깊이</h3><div class="score-circle"><div><b id="quickScore">${record.score2||record.score||'—'}</b><small> / 100</small></div></div><div class="score-caption">${record.score2?'질문이 한층 깊어졌어요!':'분석 후 점수를 확인해요'}</div></div><div class="resource-card"><span class="resource-icon">▤</span><div><b>질문이 막힐 때</b><p>사실을 묻는 데서 시작해<br>관계와 의미를 찾아보세요.</p></div><span class="resource-arrow">↗</span></div></aside></div><footer class="student-footer">오늘의 질문이 내일의 발견으로 이어집니다. <span>✦</span></footer></section></main></div>`
  enhanceQuestionTypeCards();document.querySelector('#logout').onclick=async()=>{if(demoMode){user=null;demoMode=false;login();return}try{const {googleSignOut}=await import('./firebase-client.js');await googleSignOut();user=null;if(cloudUnsub)cloudUnsub();login()}catch(error){alert(error.message)}};const q=document.querySelector('#initialQuestion'),r=document.querySelector('#revisedQuestion');q.oninput=()=>{document.querySelector('#charCount').textContent=`${q.value.length} / 300`;saveDraft(q.value,'initial')};r.oninput=()=>{document.querySelector('#revCount').textContent=`${r.value.length} / 300`;saveDraft(r.value,'revised')};document.querySelector('#charCount').textContent=`${q.value.length} / 300`;document.querySelector('#revCount').textContent=`${r.value.length} / 300`;document.querySelector('#analyze').onclick=()=>analyze(q.value,false);document.querySelector('#submitRevision').onclick=()=>analyze(r.value,true)}
function saveDraft(value,key){let arr=read(),s=arr.find(x=>x.uid===user.uid);if(!s){s={id:user.uid,uid:user.uid,name:user.name,number:user.number,email:user.email,status:'작성 중'};arr.unshift(s)}s[key]=value;s.time='방금 전';write(arr);students=arr}
function classify(q){const debate=/옳|해야|공정|정당|누구에게|바람직|이로운|선택|가치/.test(q),concept=/어떻게|왜|영향|관계|변화|원리|의미|방식|전환|차이/.test(q),fact=/무엇|누구|언제|어디|몇|뜻|란|종류/.test(q);return debate?'논쟁적 질문':concept?'개념적 질문':fact?'사실적 질문':'개념적 질문'}
function enhanceQuestionTypeCards(){
  const details=[
    {title:'사실적 질문',description:'단원에서 배우는 개념이나 구체적인 예를 묻는 질문입니다. 자료나 학습한 내용에서 답을 확인할 수 있습니다.',example:'수업 내용에 맞는 질문 예시를 불러오는 중…'},
    {title:'개념적 질문',description:'배운 사실을 이해하고 추론해 개념 사이의 연결을 찾는 질문입니다. 다른 사례에도 적용해 생각을 넓혀 봅니다.',example:'수업 내용에 맞는 질문 예시를 불러오는 중…'},
    {title:'논쟁적 질문',description:'답이 하나로 정해지지 않은 문제를 다룹니다. 근거를 비교하고 대화하며 더 깊이 생각하도록 돕습니다.',example:'수업 내용에 맞는 질문 예시를 불러오는 중…'},
  ]
  document.querySelectorAll('.type-cards article').forEach((card,index)=>{
    const detail=details[index]
    if(!detail)return
    card.dataset.questionType=detail.title
    card.querySelector('b').textContent=detail.title
    card.querySelector('p').textContent=detail.description
    card.querySelector('small').textContent=detail.example
  })
  if(!document.querySelector('#typeMatchStatus')){
    const status=document.createElement('p')
    status.id='typeMatchStatus'
    status.className='type-match-status'
    status.setAttribute('aria-live','polite')
    document.querySelector('.type-cards')?.after(status)
  }
  if(questionExamples)renderQuestionTypeExamples(questionExamples)
  else loadQuestionTypeExamples()
}
function renderQuestionTypeExamples(examples){
  const values=[examples.factual,examples.conceptual,examples.debatable]
  document.querySelectorAll('.type-cards article small').forEach((element,index)=>{
    element.textContent=values[index]||'이 질문 유형이 이 단원에 꼭 필요한지 살펴보세요.'
  })
}
async function loadQuestionTypeExamples(){
  const fields=['subject','unit','achievement','concept','idea','essential']
  const curriculum=Object.fromEntries(fields.map(key=>[key,criteria[key]||'']))
  const key=JSON.stringify(curriculum)
  if(demoMode){
    const examples={factual:'수업 자료에서 핵심 개념과 관련된 사실을 찾아볼까요?',conceptual:'핵심 개념 사이의 관계는 이 현상을 어떻게 설명할까요?',debatable:'서로 다른 관점에서 이 변화는 누구에게 어떤 영향을 줄까요?'}
    questionExamples=examples;questionExamplesKey=key;renderQuestionTypeExamples(examples);return
  }
  if(!curriculum.subject&&!curriculum.unit&&!curriculum.achievement)return
  if(questionExamples&&questionExamplesKey===key){renderQuestionTypeExamples(questionExamples);return}
  if(questionExamplesPending===key)return
  questionExamplesPending=key
  try{
    const response=await apiFetch('/api/question-examples',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({curriculum})})
    const data=await readApiResponse(response)
    if(!response.ok)throw new Error(data.error||'질문 예시를 불러오지 못했습니다.')
    if(JSON.stringify(Object.fromEntries(fields.map(field=>[field,criteria[field]||''])))!==key)return
    questionExamples=data.examples||null;questionExamplesKey=key
    if(questionExamples)renderQuestionTypeExamples(questionExamples)
  }catch(error){
    const status=document.querySelector('#typeMatchStatus')
    if(status)status.textContent='과목별 질문 예시를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'
    console.warn('Question examples unavailable',error)
  }finally{if(questionExamplesPending===key)questionExamplesPending=null}
}
function normalizeQuestionType(type){
  const value=String(type||'').trim().replace(/\s+/g,' ')
  const labels=['사실적 질문','개념적 질문','논쟁적 질문']
  return labels.find(label=>label===value)||value
}
function highlightQuestionType(type){
  type=normalizeQuestionType(type)
  const cards=[...document.querySelectorAll('.type-cards article')]
  cards.forEach(card=>card.classList.remove('is-match'))
  const selected=cards.find(card=>card.dataset.questionType===type)
  if(!selected)return
  const status=document.querySelector('#typeMatchStatus')
  if(status)status.textContent='분석 결과: '+type+'와 가장 유사한 질문입니다.'
  requestAnimationFrame(()=>{selected.classList.add('is-match');selected.scrollIntoView({behavior:'smooth',block:'nearest'})})
}
function analyzeLocalDemo(q,revision){if(!q.trim()){alert('질문을 먼저 입력해 주세요.');return}const type=classify(q);highlightQuestionType(type);const score=Math.max(24,Math.min(96,Math.round(36+Math.min(q.length,110)*.31+(type==='개념적 질문'?12:type==='논쟁적 질문'?15:0)+(q.includes('어떻게')?8:0)+(q.includes('관계')?7:0))));const advice=type==='사실적 질문'?'지금 질문은 자료에서 정보를 찾아 답할 수 있는 질문에 가까워요. 사실을 확인하는 데서 한 걸음 더 나아가, 그 사실이 생기는 원인이나 다른 개념과 맺는 관계를 살펴보세요. “이 현상은 무엇에 영향을 주며, 그 이유는 무엇일까?”처럼 관계를 생각해 볼 수 있어요.':type==='논쟁적 질문'?'여러 관점이 담긴 흥미로운 질문이에요. 서로 다른 입장을 뒷받침하는 근거가 무엇인지 살펴보고, 판단의 기준이 되는 핵심 개념을 분명히 해 보세요. 특정 집단이나 시간, 장소의 맥락을 더하면 탐구 범위가 선명해져요.':'개념 사이의 관계를 탐구할 수 있는 질문이에요. “변화”, “관계”, “지속 가능성” 같은 핵심 개념을 중심으로 원인과 결과, 서로 다른 관점의 근거를 더 살펴보면 탐구가 깊어져요. 수업에서 배운 구체적인 사례와 연결해 보세요.';const panel=revision?document.querySelector('#secondFeedback'):document.querySelector('#feedbackPanel');panel.innerHTML=`<div class="feedback-content"><div class="feedback-head"><div><span class="step-tag">STEP 03 · AI QUESTION REVIEW</span><h2>${revision?'수정한 질문의 분석 결과':'질문 분석이 완료되었어요'}</h2></div><span class="ai-badge">✦ AI 피드백</span></div><div class="review-row"><div class="type-result"><small>질문 유형</small><b class="type-pill ${type.includes('사실')?'fact-pill':type.includes('논쟁')?'debate-pill':'concept-pill'}">${type}</b></div><div class="depth-result"><div><small>학술적 깊이</small><b>${score}<small> / 100</small></b></div><div class="meter"><span style="width:${score}%"></span></div><small class="score-note">${score>70?'개념 간 관계와 관점이 잘 드러나요':'개념의 관계를 더해 탐구를 확장해 보세요'}</small></div></div><div class="feedback-note"><div class="note-title"><span>✧</span> 질문을 발전시키는 제안</div><p>${advice}</p><div class="context-note"><b>배경 지식 연결</b><span>개념 기반 탐구에서는 하나의 사실을 확인하는 데 그치지 않고, 개념 간 관계와 맥락을 설명하는 질문으로 확장합니다. 수업의 핵심 개념과 실제 사례를 연결해 근거를 찾아보세요.</span></div></div></div>`;let arr=read(),s=arr.find(x=>x.uid===user.uid);if(!s){s={id:user.uid,uid:user.uid,name:user.name,number:user.number,email:user.email};arr.unshift(s)}if(revision){s.revised=q;s.score2=score;s.type2=type;s.status='수정 완료'}else{s.initial=q;s.score=score;s.type=type;s.status='탐구 중'}s.time='방금 전';write(arr);students=arr;document.querySelector('#quickScore').textContent=revision?score:(s.score2||score);document.querySelector('.score-caption').textContent=revision?'질문이 한층 깊어졌어요!':'분석 후 점수를 확인해요';document.querySelectorAll('.step').forEach((x,i)=>{if(i<=(revision?3:2))x.classList.add('done')})}
function teacher(){activeTab='overview';teacherRender()}
function teacherRender(){app.innerHTML=`<div class="teacher-app"><aside class="teacher-sidebar"><div class="brand"><span class="brand-mark">✦</span> 질문의 발견</div><div class="teacher-context"><span class="context-avatar">H</span><div><b>화원중학교</b><small>교사 워크스페이스</small></div><span class="chev">⌄</span></div><span class="side-caption">WORKSPACE</span><button class="nav-item ${activeTab==='overview'?'nav-active':''}" data-tab="overview"><span>▦</span> 대시보드</button><button class="nav-item ${activeTab==='students'?'nav-active':''}" data-tab="students"><span>♧</span> 학생 질문 모니터링 <i class="nav-count">${students.length}</i></button><button class="nav-item ${activeTab==='curriculum'?'nav-active':''}" data-tab="curriculum"><span>⌘</span> 교육과정 설정</button><button class="nav-item ${activeTab==='library'?'nav-active':''}" data-tab="library"><span>▤</span> 자료 라이브러리</button><div class="sidebar-bottom"><div class="helpbox"><span>✧</span><b>수업 설계가 필요하신가요?</b><p>AI가 핵심 개념과 질문을 함께 다듬어 드려요.</p><button data-tab="curriculum">교육과정 설정하기 →</button></div><button class="nav-item" id="backStudent"><span>↩</span> 로그아웃</button><div class="teacher-user"><span class="context-avatar">H</span><div><b>${user.name} 선생님</b><small>교과 담당 교사</small></div><button id="logout">↪</button></div></div></aside><main class="teacher-main"><header class="teacher-top"><div class="crumb">화원중학교 <span>/</span> ${activeTab==='overview'?'대시보드':activeTab==='students'?'학생 질문 모니터링':activeTab==='curriculum'?'교육과정 설정':'자료 라이브러리'}</div><div class="top-actions"><span class="sync-badge"><i></i> 클라우드 데이터베이스 실시간 연동 <b>${cloudState==='connected'?'연결됨':'연결 중'}</b></span><button class="icon-btn">◷</button><button class="avatar teacher-avatar">H</button></div></header><div class="teacher-content">${activeTab==='overview'?overview():activeTab==='students'?studentTable():activeTab==='curriculum'?curriculum():library()}</div></main></div>`;document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{activeTab=b.dataset.tab;teacherRender()});const leaveTeacher=async()=>{if(demoMode){user=null;demoMode=false;login();return}try{const {googleSignOut}=await import('./firebase-client.js');await googleSignOut();user=null;if(cloudUnsub)cloudUnsub();login()}catch(error){alert(error.message)}};document.querySelector('#backStudent').onclick=leaveTeacher;document.querySelector('#logout').onclick=leaveTeacher;if(activeTab==='curriculum'){if(demoMode)wireCurriculumDemo();else wireCurriculum()}if(activeTab==='library'){if(demoMode)wireLibraryDemo();else wireLibrary()}if(activeTab==='students')wireFilters();if(activeTab==='overview')document.querySelector('#viewAll').onclick=()=>{activeTab='students';teacherRender()}}
function overview(){const revised=students.filter(s=>s.score2).length;return `<div class="page-heading"><div><span class="eyebrow">수업 설정 <span class="heading-dot">·</span> ${criteria.subject||'과목 미설정'} · ${criteria.unit||'단원 미설정'}</span><h1>좋은 질문이 모이고 있어요 <span>✦</span></h1><p>학생들의 탐구 과정을 살펴보고, 더 깊은 배움을 함께 설계해 보세요.</p></div><button class="dark-btn" data-tab="curriculum">＋ 교육과정 설정</button></div><section class="stat-grid"><article class="stat-card"><div class="stat-top"><span>참여 학생</span><span class="stat-icon teal">♧</span></div><b>${String(students.length).padStart(2,'0')}<small>명</small></b><div class="stat-foot"><span class="tiny-green">●</span> 이번 수업에 참여 중</div></article><article class="stat-card"><div class="stat-top"><span>작성된 질문</span><span class="stat-icon lavender">✎</span></div><b>${String(students.filter(s=>s.initial).length).padStart(2,'0')}<small>개</small></b><div class="stat-foot">초기 질문 기준</div></article><article class="stat-card"><div class="stat-top"><span>질문 발전 완료</span><span class="stat-icon apricot">↗</span></div><b>${String(revised).padStart(2,'0')}<small>명</small></b><div class="stat-foot">피드백 반영 질문</div></article><article class="stat-card"><div class="stat-top"><span>평균 깊이 점수</span><span class="stat-icon blue">◉</span></div><b>${students.length?Math.round(students.reduce((a,s)=>a+(s.score2||s.score||0),0)/students.length):0}<small>점</small></b><div class="stat-foot">수정 후 기준 점수</div></article></section><section class="teacher-grid"><div class="table-panel"><div class="section-head"><div><h2>학생 질문 모니터링 <span class="count-badge">${students.length}</span></h2><p>학생들의 질문 발전 과정을 실시간으로 확인해요.</p></div><button class="text-btn" id="viewAll">전체 보기 →</button></div><div class="table-wrap"><table><thead><tr><th>학생</th><th>초기 탐구 질문</th><th>수정 질문</th><th>질문 깊이</th><th>상태</th></tr></thead><tbody>${students.slice(0,5).map(row).join('')}</tbody></table></div><div class="table-foot"><span>학생 질문은 작성과 동시에 반영됩니다.</span><span class="online-mark"><i></i> 실시간 업데이트</span></div></div><div class="insight-panel"><div class="section-head"><div><h2>질문 유형 분포</h2><p>초기 질문 기준</p></div><button class="dots">···</button></div><div class="donut-wrap"><div class="donut"><div><b>${students.length}</b><small>질문</small></div></div></div><div class="legend"><div><i class="l-fact"></i> 사실적 질문 <b>${students.filter(s=>s.type==='사실적 질문').length}</b></div><div><i class="l-concept"></i> 개념적 질문 <b>${students.filter(s=>s.type==='개념적 질문').length}</b></div><div><i class="l-debate"></i> 논쟁적 질문 <b>${students.filter(s=>s.type==='논쟁적 질문').length}</b></div></div><div class="insight-tip"><span>✦</span><p>질문을 분석해 <b>개념 간 관계</b>를 묻는 질문으로 발전하도록 도와주세요.</p></div></div></section><section class="bottom-grid"><div class="curriculum-summary"><div class="section-head"><div><span class="eyebrow">CURRICULUM ALIGNMENT</span><h2>수업의 개념 나침반</h2></div><button class="text-btn" data-tab="curriculum">설정 편집 ↗</button></div><div class="curriculum-chips"><span>핵심 개념 <b>${criteria.concept||'변화 · 관계'}</b></span><span>성취기준 <b>${criteria.achievement||'과학 탐구 과정 이해'}</b></span></div><p>핵심 개념과 성취기준을 질문 피드백의 맥락으로 활용합니다.</p></div><div class="cloud-summary"><span class="cloud-illus">☁</span><div><span class="eyebrow">LIVE CLASSROOM</span><h2>질문이 도착하면 바로 알려드려요</h2><p>학생의 질문 작성과 수정 내용을 한 곳에서 확인할 수 있어요.</p></div></div></section>`}
function formatRubricDetails(rubric,label){
  const summary=`${label} 기준별 점수`
  if(!rubric)return `<details class="score-details"><summary>${summary}</summary><small>이 질문의 세부 기준 점수는 저장되어 있지 않습니다. 다시 분석하면 확인할 수 있습니다.</small></details>`
  const criteria=[['핵심 아이디어 연계','coreIdeaAlignment',35],['핵심 질문 연계','essentialQuestionAlignment',35],['교육과정 연계','curriculumAlignment',20],['탐구 발전','inquiryProgression',10]]
  return `<details class="score-details"><summary>${summary}</summary><ul>${criteria.map(([name,key,weight])=>`<li><span>${name} · ${weight}%</span><b>${Number(rubric[key]??0)} / 100</b></li>`).join('')}</ul><small>종합 점수는 각 기준 점수에 표시된 비율을 적용해 계산합니다.</small></details>`
}
function row(s){return `<tr><td><div class="student-cell"><span class="student-avatar">${s.name?.[0]||'?'}</span><span><b>${s.name||'학생'}</b><small>${s.number||'-'}</small></span></div></td><td class="question-cell">${s.initial||'질문 작성 중…'}<small>${s.type||'분석 대기'}</small></td><td class="question-cell">${s.revised||'아직 수정 전이에요'}<small>${s.type2||'피드백 대기'}</small></td><td><div class="score-pair"><b>${s.score??'—'}</b><span>→</span><b class="new-score">${s.score2??'—'}</b></div>${s.initial?formatRubricDetails(s.rubric,'초기 질문'):''}${s.revised?formatRubricDetails(s.rubric2,'수정 질문'):''}</td><td><span class="status ${s.revised?'status-done':'status-work'}"><i></i>${s.status||'작성 중'}</span></td></tr>`}
function studentTable(){return `<div class="page-heading"><div><span class="eyebrow">LIVE CLASS MONITORING</span><h1>학생 질문 모니터링</h1><p>작성 중인 질문부터 피드백 이후 수정 질문까지 한눈에 살펴보세요.</p></div><button class="dark-btn" id="exportCsv">↓ 질문 목록 내보내기</button></div><div class="table-panel full-table"><div class="table-toolbar"><div class="filter-tabs"><button class="filter-active" data-filter="all">전체 <b>${students.length}</b></button><button data-filter="working">작성 중</button><button data-filter="done">수정 완료</button></div><input id="searchRows" placeholder="⌕  학생 이름 또는 질문 검색" /></div><div class="table-wrap"><table><thead><tr><th>학생 / 학번</th><th>초기 탐구 질문</th><th>수정한 탐구 질문</th><th>초기 → 수정 점수</th><th>상태</th></tr></thead><tbody id="studentRows">${students.map(row).join('')}</tbody></table></div><div class="table-foot"><span>총 ${students.length}명의 학생</span><span class="online-mark"><i></i> 실시간 업데이트</span></div></div>`}
function curriculum(){return `<div class="page-heading"><div><span class="eyebrow">2022 REVISED NATIONAL CURRICULUM</span><h1>수업의 개념 나침반을 설정해요</h1><p>교육과정의 핵심 내용을 입력하면 학생 질문의 맥락에 맞춰 피드백할 수 있어요.</p></div><button class="outline-btn" id="aiCurriculum">✦ AI에게 검토 요청</button></div><div class="settings-layout"><div class="settings-main"><div class="panel settings-panel"><div class="section-head"><div><h2>수업 교육과정 정보</h2><p>입력한 내용은 모든 학생 피드백의 기준으로 사용됩니다.</p></div><span class="step-tag">수업 설정</span></div><label class="field-label">과목 및 단원</label><div class="input-pair"><input id="subject" placeholder="과목 (예: 과학)" value="${criteria.subject||''}"><input id="unit" placeholder="단원 (예: 기후와 우리 생활)" value="${criteria.unit||''}"></div><label class="field-label" for="achievement">2022 개정 교육과정 성취기준</label><textarea id="achievement" placeholder="성취기준 코드와 내용을 입력해 주세요. 예: [9과10-02] 기후 변화가 생태계와 인간 생활에 미치는 영향을 조사하고…">${criteria.achievement}</textarea><label class="field-label" for="concept">핵심 개념</label><input id="concept" placeholder="예: 변화, 관계, 지속 가능성" value="${criteria.concept}"><label class="field-label" for="idea">핵심 아이디어</label><textarea id="idea" placeholder="이 단원에서 학생들이 이해하기를 바라는 큰 아이디어를 입력해 주세요.">${criteria.idea}</textarea><label class="field-label" for="essential">핵심 질문</label><textarea id="essential" placeholder="예: 변화는 우리 삶과 환경을 어떻게 바꿀까요?">${criteria.essential}</textarea><div class="setting-actions"><button id="saveCriteria" class="primary-btn">수업 맥락 저장하기 <span>↗</span></button><button class="outline-btn" id="aiCurriculum2">✦ AI와 함께 다듬기</button></div><div id="curriculumFeedback"></div></div>${teacherRosterPanel()}</div><aside class="settings-aside"><div class="aside-note"><span class="resource-icon">✧</span><h3>맥락을 담은 피드백</h3><p>성취기준과 핵심 개념을 입력하면 학생의 질문이 수업의 학습 목표와 어떻게 연결되는지 살펴볼 수 있어요.</p><div class="note-divider"></div><b>좋은 핵심 질문은</b><ul><li>단원 전체를 아우르고</li><li>단순한 검색으로 답할 수 없으며</li><li>개념 간 관계를 생각하게 해요</li></ul></div><div class="privacy-note">◉ 수업 설정은 이 학급 워크스페이스에 저장됩니다.</div></aside></div>`}
function library(){return `<div class="page-heading"><div><span class="eyebrow">RAG KNOWLEDGE LIBRARY</span><h1>수업 자료를 피드백의 근거로</h1><p>교과서와 참고 문서를 추가하면 AI가 자료의 내용을 찾아 질문 피드백에 활용합니다.</p></div><button class="dark-btn" id="uploadTrigger">＋ 자료 추가</button></div><div class="library-layout"><div class="library-main"><div class="upload-zone" id="dropZone"><div class="upload-icon">↑</div><h2>수업 자료를 여기에 놓아주세요</h2><p>PDF, DOCX, TXT 파일을 분석해 질문 피드백의 참고 자료로 사용합니다.</p><button class="outline-btn" id="browseFile">파일 찾아보기</button><small>파일당 최대 35MB · 수업 목적의 자료만 등록해 주세요.</small><input id="filePicker" type="file" accept=".pdf,.docx,.txt,.md" multiple hidden></div><div class="section-head resource-list-head"><div><h2>자료 라이브러리 <span class="count-badge">${docNames.length}</span></h2><p>등록한 문서에서 관련 내용을 검색해 답변에 활용합니다.</p></div><div class="rag-badge"><i></i> RAG 검색 준비됨</div></div><div class="resource-list">${docNames.length?docNames.map((n,i)=>`<div class="resource-row"><span class="file-icon">▤</span><div><b>${n}</b><small>자료 ${i+1} · 인덱싱 완료</small></div><span class="indexed">검색 가능</span><button class="remove-doc" data-index="${i}">×</button></div>`).join(''):'<div class="empty-library"><span>▤</span><b>아직 등록한 자료가 없어요</b><p>질문 유형 안내 자료, 개념 기반 탐구 학습 자료, 교과서 문서를 추가해 보세요.</p></div>'}</div></div><aside class="settings-aside"><div class="aside-note"><span class="resource-icon">⌕</span><h3>자료 기반 질문 피드백</h3><p>질문 유형 예시나 개념 기반 탐구 학습 안내를 등록하면, 학생에게 자료의 근거를 바탕으로 한 구체적인 발전 제안을 제공할 수 있어요.</p><div class="note-divider"></div><b>지원 파일 형식</b><ul><li>PDF 문서</li><li>Word 문서 (DOCX)</li><li>텍스트 문서 (TXT, MD)</li></ul></div></aside></div>`}
function wireCurriculumDemo(){['achievement','concept','idea','essential'].forEach(k=>document.querySelector('#'+k).oninput=e=>criteria[k==='achievement'?'achievement':k]=e.target.value);document.querySelector('#saveCriteria').onclick=()=>{localStorage.setItem('inquiryCriteria',JSON.stringify(criteria));alert('수업 맥락을 저장했어요.')};const ai=()=>{const vals=['achievement','concept','idea','essential'].map(k=>document.querySelector('#'+k).value.trim());const box=document.querySelector('#curriculumFeedback');if(!vals.some(Boolean)){box.innerHTML='<div class="ai-suggestion">성취기준이나 핵심 개념을 먼저 입력해 주세요.</div>';return}box.innerHTML=`<div class="ai-suggestion"><b>✦ AI 검토 제안</b><p>입력한 내용을 살펴보면 <b>${vals[1]||'핵심 개념'}</b>을 중심으로 학생들이 현상 간의 관계와 변화의 원인을 탐구하도록 설계할 수 있어요. 핵심 질문에 “어떻게” 또는 “왜”를 활용하면 단순 정보 확인을 넘어서는 개념적 탐구로 이어집니다. 자료와 근거를 바탕으로 서로 다른 관점을 비교할 기회도 포함해 보세요.</p><small>수업 목표에 맞게 제안을 검토하고 직접 수정해 주세요.</small></div>`};document.querySelector('#aiCurriculum').onclick=ai;document.querySelector('#aiCurriculum2').onclick=ai;if(localStorage.getItem('inquiryCriteria'))criteria=JSON.parse(localStorage.getItem('inquiryCriteria'))}
function wireLibraryDemo(){const picker=document.querySelector('#filePicker');document.querySelector('#browseFile').onclick=()=>picker.click();document.querySelector('#uploadTrigger').onclick=()=>picker.click();picker.onchange=()=>{docNames.push(...Array.from(picker.files).map(f=>f.name));localStorage.setItem('inquiryDocs',JSON.stringify(docNames));teacherRender()};document.querySelectorAll('.remove-doc').forEach(b=>b.onclick=()=>{docNames.splice(+b.dataset.index,1);localStorage.setItem('inquiryDocs',JSON.stringify(docNames));teacherRender()})}
function wireFilters(){let filter='all';const draw=()=>{const term=document.querySelector('#searchRows').value.toLowerCase();document.querySelector('#studentRows').innerHTML=students.filter(s=>(filter==='all'||(filter==='done'?!!s.revised:!s.revised))&&(`${s.name} ${s.number} ${s.initial} ${s.revised}`.toLowerCase().includes(term))).map(row).join('')};document.querySelector('#searchRows').oninput=draw;document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-filter]').forEach(x=>x.classList.remove('filter-active'));b.classList.add('filter-active');filter=b.dataset.filter;draw()});document.querySelector('#exportCsv').onclick=()=>{const csv=['이름,학번,초기 질문,수정 질문,초기 점수,수정 점수',...students.map(s=>[s.name,s.number,s.initial,s.revised,s.score,s.score2].map(x=>`"${(x||'').replaceAll('"','""')}"`).join(','))].join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='학생_탐구질문.csv';a.click()}}
function loadSettings(){try{criteria={...criteria,...JSON.parse(localStorage.getItem('inquiryCriteria'))};docNames=JSON.parse(localStorage.getItem('inquiryDocs'))||docNames}catch{}}
async function connectFirestore(currentUser){
  try{
    const [{firebaseServices,isTeacherEmail,setTeacherEmails,getTeacherEmails,BOOTSTRAP_TEACHER_EMAIL,collection,doc,onSnapshot,getDoc,setDoc},config]=await Promise.all([import('./firebase-client.js'),import('./firebase-config.js')])
    if(!config.firebaseConfigured){cloudState='not-configured';return}
    const {db}=firebaseServices(),api={collection,doc,onSnapshot,getDoc,setDoc}
    firestore={db,api}
    if(cloudUnsub)cloudUnsub()
    const isTeacher=isTeacherEmail(currentUser.email),unsubs=[]
    const teachersRef=doc(db,'classroomSettings','teachers')
    unsubs.push(onSnapshot(teachersRef,snap=>{
      if(snap.exists())teacherEmails=snap.data().emails||[BOOTSTRAP_TEACHER_EMAIL]
      else if(currentUser.email?.toLowerCase()===BOOTSTRAP_TEACHER_EMAIL)setDoc(teachersRef,{emails:getTeacherEmails(),updatedAt:Date.now()},{merge:true}).catch(error=>console.warn('Initial teacher roster save failed',error))
      setTeacherEmails(teacherEmails)
      const input=document.querySelector('#teacherEmails')
      if(input&&document.activeElement!==input)input.value=teacherEmails.join('\n')
    },error=>console.warn('Teacher roster unavailable',error)))
    const teacherRosterSnapshot=await getDoc(teachersRef)
    if(teacherRosterSnapshot.exists()){
      teacherEmails=teacherRosterSnapshot.data().emails||[BOOTSTRAP_TEACHER_EMAIL]
      setTeacherEmails(teacherEmails)
    }
    const settingsRef=doc(db,'classroomSettings','curriculum')
    unsubs.push(onSnapshot(settingsRef,snap=>{
      if(snap.exists())criteria={...criteria,...snap.data()}
      localStorage.setItem('inquiryCriteria',JSON.stringify(criteria))
      if(document.querySelector('.teacher-app')&&activeTab==='overview')teacherRender()
      updateStudentCurriculumView()
    },error=>console.warn('Curriculum settings unavailable',error)))
    const settingsSnapshot=await getDoc(settingsRef)
    if(settingsSnapshot.exists())criteria={...criteria,...settingsSnapshot.data()}
    else if(isTeacher)await setDoc(settingsRef,criteria,{merge:true})
    localStorage.setItem('inquiryCriteria',JSON.stringify(criteria))
    if(isTeacher){
      unsubs.push(onSnapshot(collection(db,'classroomStudents'),snap=>{
        students=snap.docs.map(d=>d.data());localStorage.setItem('inquiryStudents',JSON.stringify(students))
        if(document.querySelector('.teacher-app')&&(activeTab==='overview'||activeTab==='students'))teacherRender()
        cloudState='connected'
      },error=>{cloudState='error';console.warn('Firestore connection unavailable',error)}))
    }else{
      const ref=doc(db,'classroomStudents',currentUser.uid),existing=await getDoc(ref)
      if(!existing.exists())await setDoc(ref,{uid:currentUser.uid,name:currentUser.name,number:currentUser.number,email:currentUser.email,status:'작성 중',time:'방금 전'})
      unsubs.push(onSnapshot(ref,snap=>{
        if(snap.exists()){
          const record=snap.data(),index=students.findIndex(s=>s.uid===currentUser.uid)
          if(index>=0)students[index]={...students[index],...record};else students.unshift(record)
          localStorage.setItem('inquiryStudents',JSON.stringify(students))
        }
        cloudState='connected'
      },error=>{cloudState='error';console.warn('Firestore connection unavailable',error)}))
    }
    cloudUnsub=()=>unsubs.forEach(unsubscribe=>unsubscribe())
  }catch(error){cloudState='error';console.warn('Firestore connection unavailable',error)}
}function renderAnalysisFeedback(panel,data,revision){
  const make=(tag,className,text)=>{const element=document.createElement(tag);if(className)element.className=className;if(text)element.textContent=text;return element}
  const content=make('div','feedback-content')
  const header=make('div','feedback-head'),titleGroup=make('div',''),tag=make('span','step-tag','STEP 03 · AI QUESTION REVIEW')
  titleGroup.append(tag,make('h2','',revision?'수정 질문 분석 결과':'질문 분석 결과'))
  header.append(titleGroup,make('span','ai-badge','✦ 질문 분석'))
  const row=make('div','review-row'),typeResult=make('div','type-result'),scoreResult=make('div','depth-result')
  typeResult.append(make('small','','질문 유형'),make('b','type-pill '+(data.type==='사실적 질문'?'fact-pill':data.type==='논쟁적 질문'?'debate-pill':'concept-pill'),data.type||'분석 중'))
  const scoreLine=make('div','score-value-line')
  scoreLine.append(make('b','',String(data.score??'—')),make('small','',' / 100'))
  const meter=make('div','meter'),fill=make('span','')
  fill.style.width=Math.max(0,Math.min(100,Number(data.score)||0))+'%';meter.append(fill);scoreResult.append(scoreLine,meter)
  row.append(typeResult,scoreResult);content.append(header,row)
  const addSection=(heading,text,className='feedback-section')=>{
    if(!String(text||'').trim())return
    const section=make('section',className),title=make('h3','',heading),body=make('p','',String(text).trim())
    section.append(title,body);content.append(section);return section
  }
  addSection('AI 분석 평',data.assessment||'질문의 강점과 더 살펴볼 점을 확인했어요.')
  addSection('탐구를 위한 피드백',data.feedback||'수업에서 배운 내용과 질문을 연결해 더 알아보세요.')
  addSection('관련 사실과 배경',data.background||'입력된 수업 내용과 연결되는 사실과 배경을 확인해 보세요.')
  if(Array.isArray(data.suggestions)&&data.suggestions.length){
    const section=make('section','design-suggestions'),title=make('h3','','구성 제안 · 질문 발전 방향');section.append(title)
    data.suggestions.slice(0,2).forEach((suggestion,index)=>{
      const card=make('article','design-suggestion-card')
      const type=make('span','suggestion-type',suggestion.type||(index===0?'개념적 질문':'논쟁적 질문'))
      const focus=make('h4','',String(suggestion.focus||'탐구 방향 '+(index+1)))
      card.append(type,focus)
      if(suggestion.connection)card.append(make('p','suggestion-connection',String(suggestion.connection)))
      if(suggestion.question){
        card.append(make('span','suggestion-proposal-label','질문 발전 방향'))
        card.append(make('p','suggestion-proposal',String(suggestion.question)))
      }
      section.append(card)
    })
    content.append(section)
  }
  panel.replaceChildren(content)
}async function analyzeWithApi(q,revision){
  const panel=revision?document.querySelector('#secondFeedback'):document.querySelector('#feedbackPanel')
  const button=document.querySelector(revision?'#submitRevision':'#analyze')
  let status=revision?null:document.querySelector('#analysisStatus')
  if(!revision&&!status){status=document.createElement('p');status.id='analysisStatus';status.className='analysis-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');button?.after(status)}
  if(button?.disabled)return
  if(button){button.disabled=true;button.setAttribute('aria-busy','true')}
  if(status){status.dataset.state='loading';status.textContent='수업 맥락을 확인하고 질문을 분석하고 있어요. 잠시만 기다려 주세요.'}
  panel.innerHTML='<div class="feedback-empty"><span>✦</span><b>교육과정 맥락에 따라 질문을 분석하고 있어요</b><p>과목·단원·성취기준과 등록 자료를 함께 확인합니다.</p></div>'
  try{
    const curriculum=await loadCurriculumForAnalysis()
    const response=await apiFetch('/api/analyze',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({question:q,curriculum})})
    const data=await readApiResponse(response)
    if(!response.ok)throw new Error(data.error||'AI 분석 요청에 실패했습니다.')
    const type=normalizeQuestionType(data.type),score=Number(data.score)
    data.type=type
    if(!Number.isFinite(score)||score<0||score>100)throw new Error('점수를 계산하지 못했습니다. 질문 분석을 다시 시도해 주세요.')
    data.score=Math.round(score)
    highlightQuestionType(data.type)
    renderAnalysisFeedback(panel,data,revision)
    let arr=read(),record=arr.find(item=>item.uid===user.uid)
    if(!record){record={id:user.uid,uid:user.uid,name:user.name,number:user.number,email:user.email};arr.unshift(record)}
    if(revision){record.revised=q;record.score2=score;record.type2=type;record.status='수정 완료'}else{record.initial=q;record.score=score;record.type=type;record.status='탐구 중'}
    record.time='방금 전';write(arr,{immediate:true});students=arr
    const quickScore=document.querySelector('#quickScore'),caption=document.querySelector('.score-caption')
    if(quickScore)quickScore.textContent=revision?score:(record.score2||score)
    if(caption)caption.textContent=revision?'질문이 한층 깊어졌어요!':'분석 후 점수를 확인해요'
    if(data.rubric){if(revision)record.rubric2=data.rubric;else record.rubric=data.rubric}
    if(status){status.dataset.state='done';status.textContent='분석이 완료됐어요. 아래에서 질문 유형과 피드백을 확인해 보세요.'}
    write(arr,{immediate:true});students=arr
    document.querySelectorAll('.step').forEach((step,index)=>{if(index<=(revision?3:2))step.classList.add('done')})
  }catch(error){
    if(status){status.dataset.state='error';status.textContent='분석에 실패했어요. '+error.message}
    panel.innerHTML='<div class="ai-suggestion"><b>분석을 완료하지 못했어요</b><p></p><small>로그인, Firestore 교육과정 설정, API 서버 상태를 확인해 주세요.</small></div>'
    panel.querySelector('p').textContent=error.message
  }finally{if(button){button.disabled=false;button.removeAttribute('aria-busy')}}
}function analyze(q,revision){if(!q.trim()){alert('질문을 먼저 입력해 주세요.');return}if(demoMode){analyzeLocalDemo(q,revision);return}analyzeWithApi(q,revision)}
function teacherRosterPanel(){if(user?.email?.toLowerCase()!=='airwalk9854@gmail.com')return '';return '<section class="panel teacher-roster-panel"><div class="section-head"><div><h2>교사용 계정 관리</h2><p>추가할 교사 Google 계정을 한 줄에 하나씩 입력하세요.</p></div><span class="step-tag">관리자 전용</span></div><label class="field-label" for="teacherEmails">교사 이메일 목록</label><textarea id="teacherEmails" rows="5"></textarea><small>목록에 없는 Google 계정은 학생으로 로그인합니다. 관리자 계정은 목록에서 제외할 수 없습니다.</small><div class="setting-actions"><button id="saveTeacherEmails" class="outline-btn">교사 목록 저장</button><span id="teacherRosterStatus"></span></div></section>'}
function wireCurriculum(){
  const keys=['subject','unit','achievement','concept','idea','essential']
  keys.forEach(key=>{const input=document.querySelector('#'+key);input.value=criteria[key]||'';input.oninput=()=>{criteria[key]=input.value}})
  const save=async(showMessage=true)=>{
    keys.forEach(key=>criteria[key]=document.querySelector('#'+key).value.trim())
    localStorage.setItem('inquiryCriteria',JSON.stringify(criteria))
    if(firestore&&user?.uid){
      const {db,api}=firestore
      try{await api.setDoc(api.doc(db,'classroomSettings','curriculum'),criteria,{merge:true})}
      catch(error){console.error('Curriculum sync failed',error);if(showMessage)alert('로컬에는 저장했지만 Firestore 저장에 실패했습니다. Firestore 규칙을 확인해 주세요.');return}
    }
    if(showMessage)alert('과목, 단원 및 수업 맥락을 저장했어요.')
  }
  document.querySelector('#saveCriteria').onclick=()=>save()
  const rosterButton=document.querySelector('#saveTeacherEmails')
  if(rosterButton)rosterButton.onclick=async()=>{
    const status=document.querySelector('#teacherRosterStatus')
    const emails=[...new Set(document.querySelector('#teacherEmails').value.split(/[\n,;]+/).map(email=>email.trim().toLowerCase()).filter(Boolean))]
    if(emails.some(email=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))){status.textContent='이메일 형식을 확인해 주세요.';return}
    if(!emails.includes('airwalk9854@gmail.com')){status.textContent='관리자 계정 airwalk9854@gmail.com은 목록에 포함해야 합니다.';return}
    if(!firestore){status.textContent='Firestore에 연결된 뒤 저장할 수 있습니다.';return}
    try{
      const {db,api}=firestore
      await api.setDoc(api.doc(db,'classroomSettings','teachers'),{emails,updatedAt:Date.now()})
      const {setTeacherEmails}=await import('./firebase-client.js')
      teacherEmails=emails;setTeacherEmails(emails)
      status.textContent='교사 계정 목록을 저장했습니다.'
    }catch(error){status.textContent='저장하지 못했습니다: '+error.message}
  }
  const coach=async mode=>{
    const box=document.querySelector('#curriculumFeedback')
    await save(false)
    box.innerHTML='<div class="ai-suggestion">교육과정과 등록 자료를 살펴보는 중입니다…</div>'
    try{
      const response=await apiFetch('/api/curriculum/coach',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({curriculum:criteria,mode})})
      const data=await readApiResponse(response)
      if(!response.ok)throw new Error(data.error||'AI 검토 요청에 실패했습니다.')
      if(data.idea){criteria.idea=data.idea;document.querySelector('#idea').value=data.idea}
      if(data.essential){criteria.essential=data.essential;document.querySelector('#essential').value=data.essential}
      localStorage.setItem('inquiryCriteria',JSON.stringify(criteria))
      box.innerHTML='<div class="ai-suggestion"><b>✦ AI 교육과정 피드백</b><p></p><small>초안은 성취기준 및 등록 자료를 검토해 생성했습니다. 수업 목표에 맞게 확인하고 조정해 주세요.</small></div>'
      box.querySelector('p').textContent=data.feedback||'핵심 아이디어와 핵심 질문 초안을 확인해 주세요.'
      if(data.sequence){
        const sequenceBox=document.createElement('div')
        sequenceBox.className='inquiry-sequence'
        const heading=document.createElement('b')
        heading.textContent='학생 탐구 질문의 연결 예시'
        sequenceBox.append(heading)
        for(const [key,label] of [['factual','사실적 질문'],['conceptual','개념적 질문'],['debatable','논쟁적 질문']]){
          const value=String(data.sequence[key]||'').trim()
          if(!value)continue
          const item=document.createElement('div'),name=document.createElement('strong'),text=document.createElement('p')
          name.textContent=label;text.textContent=value;item.append(name,text);sequenceBox.append(item)
        }
        box.querySelector('.ai-suggestion').append(sequenceBox)
      }
    }catch(error){box.innerHTML='<div class="ai-suggestion"><b>API 연결을 확인해 주세요</b><p></p></div>';box.querySelector('p').textContent=error.message}
  }
  document.querySelector('#aiCurriculum').onclick=()=>coach('review')
  document.querySelector('#aiCurriculum2').onclick=()=>coach('generate')
}function wireLibrary(){const picker=document.querySelector('#filePicker'),head=document.querySelector('.resource-list-head'),list=document.querySelector('.resource-list');document.querySelector('#browseFile').onclick=()=>picker.click();document.querySelector('#uploadTrigger').onclick=()=>picker.click();if(!document.querySelector('#librarySearch')){const box=document.createElement('section');box.id='librarySearch';box.className='library-search';box.innerHTML='<div class="library-search-title"><b>수업 자료 분석 및 RAG 검색</b><small>자료에 질문하면 관련 내용을 검색해 답변합니다.</small></div><div class="library-search-controls"><input id="libraryQuery" placeholder="예: 광합성과 에너지 흐름의 관계를 자료에서 찾아줘"><button class="outline-btn" id="runLibrarySearch">자료에서 찾기</button></div><div id="libraryAnswer"></div>';head.parentElement.insertBefore(box,head)}const render=docs=>{docNames=docs.map(d=>d.name);localStorage.setItem('inquiryDocs',JSON.stringify(docNames));document.querySelector('.resource-list-head .count-badge').textContent=docs.length;list.replaceChildren();if(!docs.length){list.innerHTML='<div class="empty-library"><span>▤</span><b>아직 등록한 자료가 없어요</b><p>질문 유형 안내 자료, 개념 기반 탐구 학습 자료, 교과서 문서를 추가해 보세요.</p></div>';return}docs.forEach(doc=>{const row=document.createElement('div');row.className='resource-row';const icon=document.createElement('span');icon.className='file-icon';icon.textContent='▤';const info=document.createElement('div');const name=document.createElement('b');name.textContent=doc.name;const meta=document.createElement('small');meta.textContent='OpenAI File Search · '+(doc.status==='completed'?'인덱싱 완료':'인덱싱 중');info.append(name,meta);const status=document.createElement('span');status.className='indexed';status.textContent=doc.status==='completed'?'검색 가능':'처리 중';const remove=document.createElement('button');remove.className='remove-doc';remove.textContent='×';remove.title='자료 삭제';remove.onclick=async()=>{if(!confirm('이 자료를 검색 라이브러리에서 삭제할까요?'))return;const response=await apiFetch('/api/library/'+encodeURIComponent(doc.id),{method:'DELETE'});const data=await readApiResponse(response);if(!response.ok){alert(data.error||'삭제하지 못했습니다.');return}try{if(data.storagePath){const {deleteMaterial}=await import('./firebase-client.js');await deleteMaterial(data.storagePath)}}catch(error){alert('검색 자료는 삭제했지만 Storage 원본 삭제에 실패했습니다: '+error.message)}render(docs.filter(d=>d.id!==doc.id))};row.append(icon,info,status,remove);list.append(row)})};const refresh=async()=>{const response=await apiFetch('/api/library');const data=await readApiResponse(response);render(data.documents||[]);const badge=document.querySelector('.rag-badge');if(badge)badge.innerHTML='<i></i> '+(data.searchReady?'RAG 검색 준비됨':'자료 등록 필요')};picker.onchange=async()=>{const files=Array.from(picker.files||[]);for(const file of files){const info=document.querySelector('#libraryAnswer');info.textContent=file.name+' 자료를 Firebase Storage에 저장하고 검색 인덱스를 만드는 중입니다…';let storagePath='';try{const {uploadMaterial}=await import('./firebase-client.js');storagePath=await uploadMaterial(file);const response=await apiFetch('/api/library/upload',{method:'POST',headers:{'content-type':file.type||'application/octet-stream','x-file-name':encodeURIComponent(file.name),'x-storage-path':storagePath},body:file});const data=await readApiResponse(response);if(!response.ok)throw new Error(data.error||'검색 자료 등록에 실패했습니다.');await refresh();info.textContent=file.name+' 원본은 Firebase Storage에, 검색용 자료는 OpenAI File Search에 등록했습니다.'}catch(error){if(storagePath){try{const {deleteMaterial}=await import('./firebase-client.js');await deleteMaterial(storagePath)}catch(cleanupError){console.error('Storage cleanup failed',cleanupError)}}info.textContent=error.message}}picker.value=''};document.querySelector('#runLibrarySearch').onclick=async()=>{const q=document.querySelector('#libraryQuery').value.trim(),answer=document.querySelector('#libraryAnswer');answer.textContent='등록된 수업 자료를 검색하고 있습니다…';try{const response=await apiFetch('/api/library/analyze',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({question:q})});const data=await readApiResponse(response);if(!response.ok)throw new Error(data.error||'자료 검색에 실패했습니다.');answer.textContent=data.answer}catch(error){answer.textContent=error.message}};refresh().catch(error=>{document.querySelector('#libraryAnswer').textContent=error.message})}
loadSettings();login()
