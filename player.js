'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const visible = (id, yes) => $(id).setAttribute('aria-pressed', yes);
  const signed = (n, places=0) => (n < 0 ? '−' : n > 0 ? '+' : '') + Math.abs(n).toFixed(places);
  const pad = n => String(n).padStart(2,'0');
  const clock = sec => '0:' + sec.toFixed(1).padStart(4,'0');
  const tracks = {
    clean: ['Clean target','Listen for this voice in each of the mixtures.'],
    unproc: ['Unprocessed','The target voice and room sound before equalization.'],
    flat: ['Flat-W','One gain for the entire clip, matched to ASII-WF’s GLD.'],
    wf: ['ASII-WF','Water-filling distributes gain across frequency bands.'],
    m0: ['Masking','M0 learns to mask competing sounds across all frames.'],
    sape: ['SAPE','M5 adapts the gain to speech activity and audibility in each band.'],
    m1: ['M1 · AG only','Activity control alone.'],
    m2: ['M2 · No JS','SAPE with the original direction of masking spread.'],
    m3: ['M3 · No AT','SAPE trained without the audibility penalty.'],
    m4b: ['M4b · AT only','The capped audibility loss alone added to the masking baseline.']
  };
  const min = Math.min, max = Math.max;
  let ctx, decoder, current, selected = 'clean', compare = 'unproc';
  let buffers = {}, activeKeys = [], voice, position = 0, duration = 10, loop = false;
  let playing = false, spectrum = false, lastRequest = 0, requestStart = false;
  const plot = $('wave'), painter = plot.getContext('2d');
  let amplitude = 1, cache = new Map();

  // Decode the original files at the source rate. A regular script tag works even under file://.
  function loadFiles(scene) {
    const tag = document.createElement('script');
    tag.src = 'audio/' + scene.id + '.js';
    return new Promise((resolve, reject) => {
      let payload;
      window.SAPE_AUDIO = (id, data) => { if (id === scene.id) payload = data; };
      tag.onload = () => { tag.remove(); payload ? resolve(payload) : reject(); };
      tag.onerror = () => { tag.remove(); reject(); };
      document.head.append(tag);
    });
  }
  async function decode(data) {
    const raw = atob(data);
    const bytes = new Uint8Array(raw.length);
    for(let i=0; i<bytes.length; i++) bytes[i] = raw.charCodeAt(i);
    return decoder.decodeAudioData(bytes.buffer);
  }
  async function loadScene(scene) {
    const request = ++lastRequest;
    requestStart = false;
    pause();
    current = scene;
    buffers = {};
    cache.clear();
    duration = 10;
    position = 0;
    const list = scenes.filter(s => s.format === scene.format);
    $('clip').replaceChildren(...list.map((opt,i) => new Option(
      'Example ' + pad(i+1) + '  ·  ' + signed(opt.snr) + ' dB SNR  ·  Case ' + opt.id.slice(-3), opt.id)));
    $('clip').value = scene.id;
    $('example').textContent = 'Example ' + pad(list.indexOf(scene)+1);
    $('snr').textContent = 'SNR ' + signed(scene.snr) + ' dB';
    $('ter').textContent = 'TER ' + signed(scene.ter,1) + ' dB';
    $('case').textContent = 'Case ' + scene.id.slice(-3);
    for(const format of ['wav','mp3']) visible(format, format === scene.format);
    activeKeys = Object.keys(tracks).slice(0, scene.format === 'wav' ? 6 : 10);
    if (!activeKeys.includes(selected)) selected = 'clean';
    if (!activeKeys.includes(compare)) compare = 'unproc';
    $('buttons').replaceChildren(...activeKeys.map((name,i) => {
      const btn = document.createElement('button');
      btn.className = 'track';
      btn.id = 'track-' + name;
      btn.innerHTML = '<kbd aria-hidden="true">' + (i+1)%10 + '</kbd><span>' + tracks[name][0] + '</span>';
      btn.onclick = () => switchTrack(name);
      btn.setAttribute('aria-keyshortcuts',String((i+1)%10));
      return btn;
    }));
    $('status').textContent = 'Loading audio…';
    $('play').disabled = true;
    $('play').onclick = togglePlay;
    describe(); draw(); update();
    try {
      const data = await loadFiles(scene);
      if (request !== lastRequest) return;
      window.SAPE_AUDIO = () => {};
      if (!decoder) decoder = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1,16000,16000);
      const result = await Promise.all(activeKeys.map(async name => [name,await decode(data[name])]));
      if (request !== lastRequest) return;
      buffers = Object.fromEntries(result);
      duration = min(...Object.values(buffers).map(b => b.duration));
      $('seek').max = duration;
      $('duration').textContent = clock(duration);
      $('status').textContent = '';
      amplitude = 0.001;
      for (const [,buf] of result) {
        const samples = buf.getChannelData(0);
        for (let j=0; j<samples.length; j++) amplitude = max(amplitude,Math.abs(samples[j]));
      }
      $('play').disabled = false;
      draw(); update();
    } catch {
      if (request !== lastRequest) return;
      $('status').textContent = 'Audio unavailable. Press play to retry.';
      $('play').disabled = false;
      $('play').onclick = () => loadScene(current);
    }
  }
  function move(delta) {
    const list = scenes.filter(s => s.format===current.format);
    loadScene(list[(list.indexOf(current)+delta+list.length)%list.length]);
  }
  function changeSet(format) {
    if (format !== current.format) {
      const set = scenes.filter(s => s.format === format);
      loadScene(set.find(s => s.case === current.case) || set[0]);
    }
  }
  function describe() {
    for (const key of activeKeys) visible('track-'+key, key===selected);
    $('description').textContent = tracks[selected][1];
    $('compare').textContent = tracks[compare][0];
    const metrics = current.scores[selected];
    $('scores').innerHTML = metrics
      ? '<span>ESTOI '+metrics[0].toFixed(3)+'</span><span>GLD '+metrics[1].toFixed(2)+' dB</span>'
      : '<span>'+current.format.toUpperCase()+' · 16 kHz · Mono</span>';
  }
  function switchTrack(key) {
    if(!activeKeys.includes(key) || selected===key) return;
    selected = key;
    if (key !== 'sape') compare = key;
    if (playing) start(playhead());
    describe(); draw();
  }
  function playhead() {
    if (!playing) return position;
    const elapsed = max(0, ctx.currentTime - voice.startTime) + voice.offset;
    return loop ? elapsed % duration : min(elapsed,duration);
  }
  function retire() {
    if (!voice) return;
    const old = voice;
    voice = null;
    old.source.onended = () => { old.source.disconnect(); old.gain.disconnect(); };
    const now = ctx.currentTime;
    old.gain.gain.cancelScheduledValues(now);
    old.gain.gain.setValueAtTime(old.gain.gain.value,now);
    old.gain.gain.linearRampToValueAtTime(0,now+.004);
    old.source.stop(now+.004);
  }
  function start(offset) {
    const switchTime = ctx.currentTime + (voice ? .004 : 0);
    if (voice && playing && Math.abs(playhead()-offset)<.001) offset += .004;
    retire();
    const source = ctx.createBufferSource();
    source.buffer = buffers[selected];
    source.loop = loop;
    source.loopEnd = duration;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0,switchTime);
    gain.gain.linearRampToValueAtTime(1,switchTime+.004);
    source.connect(gain).connect(ctx.destination);
    if (offset>=duration) offset = 0;
    voice = {source,gain,startTime:switchTime,offset};
    source.onended = () => {
      source.disconnect(); gain.disconnect();
      if (voice?.source !== source) return;
      voice = null; position = 0; playing = false; update();
    };
    source.start(switchTime,offset);
    playing = true;
    update();
  }
  function pause() {
    requestStart = false;
    if (playing) position = playhead();
    retire(); playing = false; update();
  }
  async function togglePlay() {
    if (playing || requestStart) return pause();
    if (!buffers[selected]) return;
    requestStart = true;
    const request = lastRequest;
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state!=='running') await ctx.resume();
      if (request!==lastRequest || !requestStart) return;
      $('status').textContent = '';
      requestStart = false;
      start(position);
    } catch {
      requestStart = false;
      $('status').textContent = 'Playback blocked. Press play to retry.';
    }
  }
  let raf;
  function update() {
    const at = playhead();
    $('seek').value = at;
    $('cursor').style.left = (100*at/duration)+'%';
    $('time').textContent = clock(at);
    const label = playing ? 'Pause' : 'Play';
    if ($('play').getAttribute('aria-label') !== label) {
      $('play').setAttribute('aria-label', label);
      $('play').querySelector('use').setAttribute('href',playing?'#i-pause':'#i-play');
    }
    cancelAnimationFrame(raf);
    if (playing) raf = requestAnimationFrame(update);
  }
  function seek(t) {
    position = max(0,min(duration,t));
    if(playing) start(position);
    else update();
  }
  function toggleLoop() {
    const now = playhead();
    loop = !loop;
    visible('loop',loop);
    if(voice) start(now);
  }

  // 256-sample Hann window, 64-sample hop, 16 kHz. Display decoded track power.
  function spectrogram(samples) {
    const N=256, cols = 1+Math.floor((samples.length-N)/64);
    const map = document.createElement('canvas');
    map.width=cols; map.height=N/2+1;
    const c = map.getContext('2d');
    const grid = c.createImageData(cols,map.height);
    const reverse = Array.from({length:N},(_,j)=>parseInt(j.toString(2).padStart(8,'0').split('').reverse().join(''),2));
    const hann = reverse.map(j=>.5-.5*Math.cos(2*Math.PI*j/N));
    const cos = Array.from({length:N},(_,k)=>Math.cos(-2*Math.PI*k/N));
    const sin = Array.from({length:N},(_,k)=>Math.sin(-2*Math.PI*k/N));
    const re = new Float32Array(N), im = new Float32Array(N);
    const stops = [[9,40,37],[20,83,73],[99,166,136],[229,202,135],[255,239,201]];
    for (let x=0; x<cols; x++) {
      im.fill(0);
      for(let i=0;i<N;i++) re[i]=samples[64*x+reverse[i]]*hann[i];
      for(let step=2;step<=N;step*=2) {
        const half=step/2, stride=N/step;
        for(let i=0;i<N;i+=step) for(let j=0;j<half;j++){
          const a=i+j,b=a+half,t=j*stride;
          const u=re[b]*cos[t]-im[b]*sin[t],v=re[b]*sin[t]+im[b]*cos[t];
          re[b]=re[a]-u; im[b]=im[a]-v; re[a]+=u; im[a]+=v;
        }
      }
      for(let i=0;i<=N/2;i++){
        const db=10*Math.log10((re[i]**2+im[i]**2)/4096+1e-12);
        const z=min(3.9999,max(0,(db+85)/20)), j=Math.floor(z);
        const idx=((N/2-i)*cols+x)*4;
        for(let k=0;k<3;k++) grid.data[idx+k]=stops[j][k]+(stops[j+1][k]-stops[j][k])*(z-j);
        grid.data[idx+3]=255;
      }
    }
    c.putImageData(grid,0,0); return map;
  }
  function draw(){
    const ratio=window.devicePixelRatio||1;
    plot.width = Math.round(plot.clientWidth*ratio);
    plot.height = Math.round(plot.clientHeight*ratio);
    const w=plot.width,h=plot.height;
    if(!buffers[selected] || !w || !h) return;
    const samples=buffers[selected].getChannelData(0);
    if (spectrum) {
      if (!cache.has(selected)) cache.set(selected,spectrogram(samples));
      painter.drawImage(cache.get(selected),0,0,w,h);
      return;
    }
    const count=max(1,Math.floor(w/(ratio*3.35)));
    const step=w/count;
    painter.fillStyle='#b4ddc7';
    for(let x=0;x<count;x++) {
      const until=Math.floor((x+1)*samples.length/count);
      let peak=0;
      for(let j=Math.floor(x*samples.length/count);j<until;j++) peak=max(peak,Math.abs(samples[j]));
      const bar=max(2*ratio,h*.94*Math.pow(peak/amplitude,.54));
      painter.fillRect(Math.round(x*step),(h-bar)/2,Math.ceil(step*.56),bar);
    }
  }
  $('viz').onclick = () => {
    spectrum=!spectrum;
    $('viz').querySelector('span').textContent=spectrum?'Show waveform':'Show spectrogram';
    $('viz').querySelector('use').setAttribute('href',spectrum?'#i-wave':'#i-spectrum');
    $('freq').hidden=!spectrum;
    draw();
  };
  $('quick-a').onclick=()=>switchTrack(compare);
  $('quick-b').onclick=()=>switchTrack('sape');
  $('prev').onclick=()=>move(-1);
  $('next').onclick=()=>move(1);
  $('wav').onclick=()=>changeSet('wav');
  $('mp3').onclick=()=>changeSet('mp3');
  $('clip').onchange=()=>loadScene(scenes.find(s => s.id===$('clip').value));
  $('restart').onclick=()=>seek(0);
  $('loop').onclick=toggleLoop;
  $('seek').oninput=e=>seek(+e.target.value);
  new ResizeObserver(draw).observe($('plot'));
  let tabFocus = false;
  document.addEventListener('pointerdown',()=>{ tabFocus = false; });
  document.addEventListener('keydown',e=>{
    if(e.key==='Tab') tabFocus=true;
    if(e.ctrlKey||e.altKey||e.metaKey||e.target.matches('select,textarea,summary,a,[contenteditable=true]')) return;
    const key=e.key.toLowerCase();
    if (key===' ' && tabFocus && e.target.matches('button')) return;
    if (key.startsWith('arrow') && e.target.matches('input')) return;
    if (!key.startsWith('arrow') && e.repeat) return;
    if (key===' ') $('play').click();
    else if (key==='l') toggleLoop();
    else if (key==='a') switchTrack(compare);
    else if (key==='b') switchTrack('sape');
    else if (key==='arrowleft'||key==='arrowright') seek(playhead()+(key==='arrowleft'?-1:1));
    else if (/^[0-9]$/.test(key)) switchTrack(activeKeys[(Number(key)+9)%10]);
    else return;
    e.preventDefault();
  });

  // All six comparisons use the same 672 central decisions.
  const rows = [
    ['SAPE / WF',100,88.7,78.2,95.4],['SAPE / M0',93,82.3,73.3,90.6],
    ['SAPE / Flat-W',89,81.1,69.1,91.1],['M0 / WF',74,62.8,45.5,78.3],
    ['M0 / Flat-W',51,48.1,32.1,64.4],['Flat-W / WF',69,64.6,47.0,80.0]
  ];
  for(const [pair,count,bt,lo,hi] of rows) {
    const row = document.createElement('div');
    row.className='chart-row';
    row.setAttribute('role','row');
    const raw=count/112*100;
    row.innerHTML='<span role="cell">'+pair+'</span><span role="cell">'+count+'/112 · '+raw.toFixed(1)+'%</span>'+
      '<div class="estimate" role="cell" aria-hidden="true" style="--observed:'+raw+'%;--low:'+lo+'%;--range:'+(hi-lo)+'%;--point:'+((bt-lo)/(hi-lo)*100)+'%"><i class="solid"></i><i class="interval"></i></div>'+
      '<span role="cell">'+bt.toFixed(1)+'% ['+lo.toFixed(1)+'–'+hi.toFixed(1)+']</span>';
    $('chart').appendChild(row);
  }
  loadScene(scenes.find(s => s.id==='wav054'));
})();
