'use strict';
const $ = id => document.getElementById(id);
const classics = ['Rock', 'Paper', 'Scissors'];
let moves = [...classics], draft = [], activeRound = null, lastProof = null;
let epoch = 0, chatEpoch = 0, busy = false, dragIndex = null;
const icons = new Map([['rock','🪨'],['paper','📄'],['scissors','✂️'],['fire','🔥'],['water','💧'],['lightning','⚡'],['ice','❄️'],['osiris','☀'],['borg','⬡']]);
const symbols = ['✦','◆','⬢','☄','☾','✺','◇','✴','⚜','◈'];
function moveIcon(name, index) { return icons.get(name.toLowerCase()) || symbols[index % symbols.length]; }
function text(id, value) { $(id).textContent = value; }
function el(tag, className, content) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (content !== undefined) e.textContent = content;
  return e;
}
async function post(path, data) {
  const res = await fetch(path, {method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store'});
  let body;
  try { body = await res.json(); } catch { body = {}; }
  if (!res.ok) throw new Error(body.error || (res.status === 429 ? 'Too many requests. Please try again in a minute.' : 'The server could not complete the request. Try again.'));
  return body;
}
function resultOf(a,b,n) {
  if (a === b) return 'draw';
  return (a-b+n)%n <= Math.floor(n/2) ? 'win' : 'lose';
}
function showError(message) { text('game-error', message); $('game-error').hidden = !message; }
function setFairStatus(value, muted = true) {
  text('fair-status', value); $('fair-status').classList.toggle('muted-pill', muted);
}
function renderMoves() {
  const grid = $('move-grid'); grid.replaceChildren();
  moves.forEach((name,i) => {
    const b = el('button','move-btn'); b.type='button'; b.disabled=true;
    const symbol = el('span','move-symbol',moveIcon(name,i)); symbol.setAttribute('aria-hidden','true');
    b.append(symbol,el('span','',name)); b.addEventListener('click',()=>play(i)); grid.append(b);
  });
  text('configuration-count', moves.length+' moves');
}
function disableMoves(disabled) {
  [...$('move-grid').children].forEach(b=>b.disabled=disabled);
}
function setResult(kind, title, description) {
  $('result').className='result '+kind;
  text('result',title); text('result-detail',description);
}
async function startRound() {
  const version = ++epoch;
  activeRound = null; lastProof = null; busy = true;
  showError('');
  $('next-round').hidden=true; $('next-round').textContent='Play again ↻';
  $('proof-details').hidden=true; $('proof-details').open=false;
  $('copy-hmac').disabled=true; text('commitment','Preparing…'); setFairStatus('Waiting');
  text('player-icon','?'); text('computer-icon','?'); text('player-move','Waiting'); text('computer-move','Hidden');
  setResult('neutral','Preparing round…','The computer is choosing its move.');
  renderMoves();
  try {
    const config = [...moves];
    const data = await post('/api/round/start',{moves:config});
    if(version!==epoch) return;
    if(typeof data.roundId !== 'string' || !/^[0-9a-f]{64}$/i.test(data.commitment)) throw new Error('Invalid commitment received.');
    activeRound={id:data.roundId, commitment:data.commitment.toLowerCase(), moves:config};
    text('commitment',activeRound.commitment);
    $('copy-hmac').disabled=false; setFairStatus('Committed',false);
    setResult('neutral','Your turn','The computer’s move is locked. Choose any move below.');
    disableMoves(false);
  } catch(err) {
    if(version!==epoch) return;
    text('commitment','Unavailable'); setFairStatus('Unavailable');
    setResult('neutral','Round unavailable','A commitment is required before you can play.');
    showError(err.message); $('next-round').textContent='Retry ↻'; $('next-round').hidden=false;
  } finally { if(version===epoch) busy=false; }
}
async function play(i) {
  if(!activeRound || busy) return;
  const version=epoch, round=activeRound;
  busy=true; disableMoves(true); showError('');
  $('move-grid').children[i].classList.add('selected');
  text('player-icon',moveIcon(round.moves[i],i)); text('player-move',round.moves[i]);
  setResult('neutral','Revealing…','Checking the committed move.');
  try {
    const data=await post('/api/round/play',{roundId:round.id,playerIndex:i});
    if(version!==epoch) return;
    activeRound=null;
    if(!Number.isInteger(data.computerIndex) || data.computerIndex<0 || data.computerIndex>=round.moves.length ||
      round.moves[data.computerIndex]!==data.computerMove || data.playerMove!==round.moves[i] ||
      resultOf(i,data.computerIndex,round.moves.length)!==data.result) throw new Error('The revealed result is inconsistent with the game configuration.');
    text('computer-icon',moveIcon(data.computerMove,data.computerIndex)); text('computer-move',data.computerMove);
    if(data.result==='win') setResult('win','VICTORY!',data.playerMove+' beats '+data.computerMove+'.');
    else if(data.result==='lose') setResult('lose','DEFEAT',data.computerMove+' beats '+data.playerMove+'.');
    else setResult('draw','DRAW','You both chose '+data.playerMove+'.');
    // The original commitment is retained from start, not trusted from the reveal.
    lastProof={original:round.commitment, received:data.commitment, message:data.message,key:data.key, computerMove:data.computerMove};
    text('proof-message',data.message); text('proof-key',data.key); text('computed-hmac','Not yet calculated');
    $('proof-details').hidden=false; setFairStatus('Revealed',false);
    await verifyProof();
  } catch(err) {
    if(version!==epoch) return;
    activeRound=null; showError(err.message); setResult('neutral','Round interrupted','Start a new round to play again.'); setFairStatus('Unavailable');
  } finally {
    if(version===epoch) { busy=false; $('next-round').hidden=false; }
  }
}
async function verifyProof() {
  if(!lastProof) return;
  const proof=lastProof;
  $('verify-result').classList.remove('bad');
  text('verify-result','Checking commitment…');
  try {
    if(!/^[0-9a-f]{64}$/i.test(proof.key)||proof.message!==proof.computerMove) throw new Error('Invalid proof data.');
    if(!window.crypto?.subtle) throw new Error('Verification requires HTTPS or localhost.');
    const bytes = Uint8Array.from(proof.key.match(/../g),x=>parseInt(x,16));
    const key=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(proof.message));
    const computed=Array.from(new Uint8Array(sig),x=>x.toString(16).padStart(2,'0')).join('');
    if(lastProof!==proof) return;
    text('computed-hmac',computed);
    const valid=computed===proof.original&&proof.received===proof.original;
    text('verify-result',valid?'✓ Match — commitment verified.':'✗ Mismatch — the move could not be verified.');
    $('verify-result').classList.toggle('bad',!valid);
    setFairStatus(valid?'Verified':'Mismatch',!valid);
  } catch(err) {
    if(lastProof!==proof) return;
    text('verify-result','Unable to verify: '+err.message); $('verify-result').classList.add('bad');
    setFairStatus('Unverified');
  }
}
async function copyText(id,btn) {
  const original=btn.textContent;
  try { await navigator.clipboard.writeText($(id).textContent); btn.textContent='Copied!'; }
  catch { btn.textContent='Select to copy'; }
  setTimeout(()=>{btn.textContent=original;},1300);
}
$('copy-hmac').addEventListener('click',()=>copyText('commitment',$('copy-hmac')));
$('copy-key').addEventListener('click',()=>copyText('proof-key',$('copy-key')));
$('verify').addEventListener('click',verifyProof);
$('next-round').addEventListener('click',startRound);

// Settings
const names=['Osiris','Fire','Borg','Aurora','Nova','Phoenix','Thunder','Echo','Orion','Zephyr','Titan','Comet','Onyx','Lotus','Ember','Frost','Atlas','Nebula','Storm','Quartz','Vortex','Cinder','Luna','Iris','Draco','Sphinx','Blaze','Coral','Jade','Aether','Helios','Artemis','Tempest','Nexus','Raven','Solaris','Talon','Saber','Ripple','Zenith','Cygnus','Nimbus','Obsidian','Cobalt'];
const adjectives=['Silver','Golden','Crystal','Wild','Cosmic','Silent','Mystic','Crimson','Electric','Midnight','Azure','Velvet','Lunar','Solar','Ancient','Radiant'];
function niceName() {
  const used = new Set(draft.map(n=>n.trim().toLowerCase()));
  const available=names.filter(n=>!used.has(n.toLowerCase()));
  if(available.length) return available[Math.floor(Math.random()*available.length)];
  const combos=adjectives.flatMap(a=>names.map(n=>a+' '+n)).filter(n=>!used.has(n.toLowerCase()));
  if(combos.length) return combos[Math.floor(Math.random()*combos.length)];
  for(let i=2;;i++){
    const n=adjectives[Math.floor(Math.random()*adjectives.length)]+' '+names[Math.floor(Math.random()*names.length)]+' '+i;
    if(!used.has(n.toLowerCase())) return n;
  }
}
function validateDraft() {
  let error='';
  const clean=draft.map(n=>n.trim());
  if(clean.length<3||clean.length%2===0) error='Choose an odd number of moves, at least three.';
  else if(clean.some(n=>!n)) error='Give each move a nonempty name.';
  else if(new Set(clean.map(n=>n.toLowerCase())).size!==clean.length) error='Move names must be unique (ignoring capitalization).';
  text('settings-error',error); $('save-moves').disabled=!!error;
  text('draft-count',draft.length+' moves'); return !error;
}
function reorder(from,to) {
  if(from===to||to<0||to>=draft.length) return;
  const [name]=draft.splice(from,1); draft.splice(to,0,name); renderDraft();
}
function renderDraft() {
  const list=$('settings-list'); list.replaceChildren();
  draft.forEach((name,i)=>{
    const row=el('li','move-row');
    const grip=el('button','grip','⠿'); grip.type='button'; grip.draggable=true; grip.title='Drag to reorder'; grip.setAttribute('aria-label','Drag '+name+' to reorder');
    grip.addEventListener('dragstart',e=>{dragIndex=i; e.dataTransfer.effectAllowed='move'; e.dataTransfer.setData('text/plain',String(i));});
    grip.addEventListener('dragend',()=>{dragIndex=null;document.querySelectorAll('.drag-over').forEach(r=>r.classList.remove('drag-over'));});
    row.addEventListener('dragover',e=>{if(dragIndex!==null){e.preventDefault();e.dataTransfer.dropEffect='move';row.classList.add('drag-over');}});
    row.addEventListener('dragleave',()=>row.classList.remove('drag-over'));
    row.addEventListener('drop',e=>{e.preventDefault();if(dragIndex!==null) reorder(dragIndex,i);dragIndex=null;});
    const input=el('input');input.value=name;input.type='text';input.setAttribute('aria-label','Move '+(i+1)+' name');
    input.addEventListener('input',()=>{draft[i]=input.value;grip.setAttribute('aria-label','Drag '+input.value+' to reorder');validateDraft();});
    function action(symbol,label,fn,disabled=false,extra='') {
      const b=el('button','icon-btn '+extra,symbol);b.type='button';b.title=label;b.setAttribute('aria-label',label);b.disabled=disabled;b.addEventListener('click',fn);return b;
    }
    const up=action('↑','Move '+(i+1)+' up',()=>reorder(i,i-1),i===0);
    const down=action('↓','Move '+(i+1)+' down',()=>reorder(i,i+1),i===draft.length-1);
    const del=action('×','Remove move '+(i+1),()=>{draft.splice(i,1);renderDraft();},draft.length<=3,'remove-btn');
    row.append(grip,input,up,down,del);list.append(row);
  });
  validateDraft();
}
$('settings-open').addEventListener('click',()=>{draft=[...moves];renderDraft();$('settings-dialog').showModal();});
$('settings-close').addEventListener('click',()=>$('settings-dialog').close());
$('add-moves').addEventListener('click',()=>{draft.push(niceName());draft.push(niceName());renderDraft();$('settings-list').scrollTop=$('settings-list').scrollHeight;});
$('reset-moves').addEventListener('click',()=>{draft=[...classics];renderDraft();});
$('settings-form').addEventListener('submit',e=>{
  e.preventDefault();if(!validateDraft())return;
  moves=draft.map(n=>n.trim());$('settings-dialog').close();
  chatEpoch++; $('send').disabled=false; $('question').disabled=false;
  $('messages').replaceChildren();appendMessage('bot','The move set has changed. Ask me about the updated rules!','Assistant');
  renderSuggestions(); startRound();
});

// Rules table and natural-language help
function openRules() {
  const body=$('rules-body');body.replaceChildren();
  moves.forEach((name,i)=>{
    const tr=el('tr');
    const beats=moves.filter((_,j)=>resultOf(i,j,moves.length)==='win');
    const loses=moves.filter((_,j)=>resultOf(i,j,moves.length)==='lose');
    const th=el('th','',name);th.scope='row';tr.append(th,el('td','',beats.join(', ')),el('td','',loses.join(', ')));body.append(tr);
  });
  $('rules-dialog').showModal();
}
$('view-rules').addEventListener('click',openRules);
$('rules-close').addEventListener('click',()=>$('rules-dialog').close());
$('rules-done').addEventListener('click',()=>$('rules-dialog').close());
for(const dialog of [$('settings-dialog'),$('rules-dialog')]) dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
function appendMessage(role,message,label) {
  const item=el('div','message '+role);
  item.append(el('div','message-label',label.toUpperCase()),el('p','',message));$('messages').append(item);
  $('messages').scrollTop=$('messages').scrollHeight;return item;
}
function renderSuggestions() {
  const items=['What beats '+moves[0]+'?','Does '+moves[1]+' beat '+moves[0]+'?','Best strategy?'];
  $('suggestions').replaceChildren();
  for(const q of items) {
    const b=el('button','suggestion',q);b.type='button';b.addEventListener('click',()=>{if($('send').disabled)return;$('question').value=q;ask(q);});$('suggestions').append(b);
  }
}
async function ask(question) {
  if($('send').disabled||!question.trim()) return;
  const version=chatEpoch; question=question.trim(); $('question').value='';
  $('send').disabled=true; $('question').disabled=true;
  appendMessage('user',question,'You');
  const thinking=appendMessage('bot','Thinking…','Assistant');
  try {
    const data=await post('/api/help',{question,moves:[...moves]});
    if(version!==chatEpoch)return;
    thinking.remove();appendMessage('bot',data.answer,'Assistant · '+data.source);
  } catch(err) {
    if(version!==chatEpoch)return;
    thinking.remove();appendMessage('bot',err.message,'Assistant');
  } finally {if(version===chatEpoch){$('send').disabled=false;$('question').disabled=false;}}
}
$('chat-form').addEventListener('submit',e=>{e.preventDefault();ask($('question').value);});
$('question').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();ask($('question').value);}});
renderSuggestions();
startRound();
