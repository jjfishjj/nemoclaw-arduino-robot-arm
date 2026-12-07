(() => {
  'use strict';

  const runtime = window.BlueVialRuntime;
  if (!runtime) throw new Error('Blue Vial runtime was not initialized');

  const { THREE, scene, camera, renderer } = runtime;
  const $ = id => document.getElementById(id);
  const CANVAS_W = 1600;
  const CANVAS_H = 360;
  const PANEL_W = 5.6;
  const PANEL_H = PANEL_W * CANVAS_H / CANVAS_W;
  const CAMERA_DISTANCE = 5.7;
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable for the 3D control panel');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;

  const panel = new THREE.Group();
  panel.name = 'floating_control_panel_3d';
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(PANEL_W, PANEL_H, 0.075),
    new THREE.MeshBasicMaterial({
      color: 0x081317,
      transparent: true,
      opacity: 0.96,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  backing.name = 'floating_control_panel_backing_3d';
  backing.renderOrder = 990;
  panel.add(backing);

  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(PANEL_W, PANEL_H),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  surface.name = 'floating_control_panel_surface_3d';
  surface.position.z = 0.043;
  surface.renderOrder = 991;
  panel.add(surface);

  const frameMaterial = new THREE.MeshBasicMaterial({
    color: 0x54bbb3,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const frameDepth = 0.04;
  const frameBars = [
    [PANEL_W, 0.018, 0, PANEL_H / 2],
    [PANEL_W, 0.018, 0, -PANEL_H / 2],
    [0.018, PANEL_H, -PANEL_W / 2, 0],
    [0.018, PANEL_H, PANEL_W / 2, 0],
  ];
  for (const [width, height, x, y] of frameBars) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width, height, frameDepth), frameMaterial);
    bar.position.set(x, y, 0.065);
    bar.renderOrder = 992;
    panel.add(bar);
  }
  for (const [x, color] of [[-PANEL_W / 2 + 0.12, 0x66e5bf], [PANEL_W / 2 - 0.12, 0xf2ad59]]) {
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 12, 10),
      new THREE.MeshBasicMaterial({ color, depthTest: false, toneMapped: false }),
    );
    led.position.set(x, PANEL_H / 2 - 0.075, 0.095);
    led.renderOrder = 993;
    panel.add(led);
  }
  scene.add(panel);

  const scenarioButtons = [
    { id: 'scenario:blue-vial', x: 420, y: 66, w: 370, h: 92, label: 'BLUE VIAL', sub: '藥瓶定位與抓取', tone: 'cyan' },
    { id: 'scenario:delivery', x: 804, y: 66, w: 370, h: 92, label: 'FOOD DELIVERY', sub: '送餐機器人路線', tone: 'green' },
    { id: 'scenario:laser-coating', x: 1188, y: 66, w: 370, h: 92, label: 'LASER LAB', sub: '半導體晶圓視覺示意', tone: 'violet' },
  ];
  const controlButtons = [];
  let buttonX = 420;
  for (const [id, width, label, sub, tone] of [
    ['mode:SIL', 150, 'SIL', '軟體模擬', 'cyan'],
    ['mode:HIL', 150, 'HIL', '人工閘門', 'cyan'],
    ['hil-confirm', 180, 'CONFIRM', '確認模擬工作區', 'green'],
    ['run', 210, 'RUN / PAUSE', '執行情境任務', 'green'],
    ['reset', 150, 'RESET', '重置情境', 'neutral'],
    ['estop', 220, 'E-STOP', '模擬急停／清除鎖存', 'red'],
  ]) {
    controlButtons.push({ id, x: buttonX, y: 204, w: width, h: 104, label, sub, tone });
    buttonX += width + 10;
  }
  const buttons = [...scenarioButtons, ...controlButtons];
  panel.userData.canvasWidth = CANVAS_W;
  panel.userData.canvasHeight = CANVAS_H;
  panel.userData.buttons = buttons.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));

  function roundedRect(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.lineTo(x + width - r, y);
    context.quadraticCurveTo(x + width, y, x + width, y + r);
    context.lineTo(x + width, y + height - r);
    context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    context.lineTo(x + r, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - r);
    context.lineTo(x, y + r);
    context.quadraticCurveTo(x, y, x + r, y);
    context.closePath();
  }

  function wrappedLines(text, maxWidth, font, maxLines = 2) {
    ctx.font = font;
    const source = String(text || '').trim();
    const spaced = /\s/.test(source);
    const words = spaced ? source.split(/\s+/).filter(Boolean) : Array.from(source);
    const lines = [];
    let line = '';
    for (const word of words) {
      const candidate = line ? (spaced ? `${line} ${word}` : `${line}${word}`) : word;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      lines.length = maxLines;
      let last = lines[maxLines - 1];
      while (last.length > 2 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
      lines[maxLines - 1] = `${last}…`;
    }
    return lines;
  }

  function readState() {
    const scenario = $('scenarioSelect')?.value || 'blue-vial';
    const scenarioSelect = $('scenarioSelect');
    const mode = document.querySelector('.mode.active')?.dataset.mode || 'SIL';
    const estopLatched = $('estop')?.classList.contains('latched') || false;
    const confirmButton = $('confirmBtn');
    const runText = $('runBtn')?.textContent.trim().replace(/\s+/g, ' ') || '執行情境任務';
    const mission = document.querySelector('.taskbox')?.value || '';
    return {
      scenario,
      label: scenarioSelect?.selectedOptions?.[0]?.textContent.trim() || 'Blue Vial · 藥瓶抓取',
      target: document.querySelector('.target-name')?.textContent.trim() || 'BLUE VIAL',
      mission,
      phase: $('phaseMetric')?.textContent.trim() || '待命',
      status: $('statusBadge')?.textContent.trim().replace(/^●\s*/, '') || 'READY / MOCK',
      mode,
      estopLatched,
      hilConfirmed: confirmButton?.classList.contains('confirmed') || false,
      hilVisible: confirmButton?.classList.contains('show') || false,
      runText,
      running: /RUNNING/.test($('statusBadge')?.textContent || ''),
    };
  }

  function drawButton(button, state) {
    const selectedScenario = button.id === `scenario:${state.scenario}`;
    const selectedMode = button.id === `mode:${state.mode}`;
    const isConfirm = button.id === 'hil-confirm';
    const disabled = (isConfirm && !state.hilVisible)
      || (button.id.startsWith('scenario:') && (state.running || state.estopLatched))
      || (button.id.startsWith('mode:') && (state.running || state.estopLatched))
      || (button.id === 'reset' && state.estopLatched);
    const active = selectedScenario || selectedMode || (isConfirm && state.hilConfirmed)
      || (button.id === 'estop' && state.estopLatched);
    const palette = {
      cyan: ['#102c32', '#5abac4'],
      green: ['#102e29', '#65d6a9'],
      violet: ['#211f3a', '#a29cff'],
      neutral: ['#192529', '#789096'],
      red: ['#421b22', '#f06b76'],
    };
    const [baseFill, baseStroke] = palette[button.tone] || palette.neutral;
    const fill = disabled ? '#11191c' : active ? '#1b514d' : baseFill;
    const stroke = disabled ? '#344246' : active ? '#8ce1ca' : baseStroke;
    const text = disabled ? '#69777a' : '#e0f0ef';

    roundedRect(ctx, button.x, button.y, button.w, button.h, 14);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = active ? 3 : 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = text;
    let label = button.label;
    let sub = button.sub;
    if (button.id === 'run') label = state.runText.replace(/[▶Ⅱ]/g, '').trim().toUpperCase();
    if (button.id === 'run' && /RUNNING/.test(state.status)) label = 'PAUSE / RESUME';
    if (button.id === 'estop' && state.estopLatched) {
      label = 'CLEAR E-STOP';
      sub = '清除模擬鎖存';
    }
    ctx.font = '700 25px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(label, button.x + button.w / 2, button.y + button.h / 2 - 9, button.w - 16);
    ctx.font = '500 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = disabled ? '#566467' : '#9cb8b9';
    ctx.fillText(sub, button.x + button.w / 2, button.y + button.h / 2 + 24, button.w - 16);
  }

  function drawPanel(state) {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    bg.addColorStop(0, 'rgba(9,22,27,.97)');
    bg.addColorStop(1, 'rgba(6,15,19,.95)');
    roundedRect(ctx, 1, 1, CANVAS_W - 2, CANVAS_H - 2, 20);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#37656a';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#80dcd1';
    ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('ROBOT SCENARIO LAB  /  3D CONTROL DECK', 30, 36);
    ctx.fillStyle = '#71888d';
    ctx.font = '500 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('CLICK THE 3D BUTTONS · MOCK ONLY', CANVAS_W - 30, 36);

    ctx.beginPath();
    ctx.moveTo(400, 52);
    ctx.lineTo(400, CANVAS_H - 24);
    ctx.strokeStyle = '#294449';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#7d979b';
    ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('ACTIVE SCENARIO', 30, 77);
    ctx.fillStyle = '#e0f2ef';
    ctx.font = '700 25px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(state.label, 30, 109, 350);
    ctx.fillStyle = '#86a2a4';
    ctx.font = '600 17px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`TARGET · ${state.target}`, 30, 138, 350);

    ctx.fillStyle = '#70878b';
    ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('MISSION', 30, 165);
    ctx.fillStyle = '#b8cece';
    ctx.font = '500 18px ui-sans-serif, system-ui, sans-serif';
    wrappedLines(state.mission, 344, ctx.font, 2).forEach((line, index) => ctx.fillText(line, 30, 190 + index * 23, 350));

    const statusColor = state.estopLatched ? '#ff8087' : /COMPLETE/.test(state.status) ? '#8fe4ae' : '#7fe0d0';
    roundedRect(ctx, 28, 246, 350, 38, 8);
    ctx.fillStyle = 'rgba(12,31,34,.9)';
    ctx.fill();
    ctx.strokeStyle = state.estopLatched ? '#aa4852' : '#2c5c5b';
    ctx.stroke();
    ctx.fillStyle = statusColor;
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`${state.mode} · ${state.phase} · ${state.estopLatched ? 'STOP LATCHED' : 'MOCK'}`, 40, 271, 330);
    ctx.fillStyle = '#bc9b77';
    ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('NO HARDWARE · NO REAL DELIVERY / PROCESS', 30, 325, 355);

    for (const button of scenarioButtons) drawButton(button, state);
    for (const button of controlButtons) drawButton(button, state);
    texture.needsUpdate = true;
  }

  let lastSignature = '';
  function refreshPanel() {
    const state = readState();
    const signature = JSON.stringify(state);
    if (signature !== lastSignature) {
      lastSignature = signature;
      drawPanel(state);
    }
  }

  function placePanel(now) {
    const verticalSpan = 2 * CAMERA_DISTANCE * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const horizontalSpan = verticalSpan * camera.aspect;
    const width = Math.min(PANEL_W, horizontalSpan * 0.92);
    const scale = width / PANEL_W;
    const height = PANEL_H * scale;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const topOffset = verticalSpan / 2 - height / 2 - 0.28 + Math.sin(now * 0.0012) * 0.012;
    panel.position.copy(camera.position).addScaledVector(forward, CAMERA_DISTANCE).addScaledVector(up, topOffset);
    panel.quaternion.copy(camera.quaternion);
    panel.scale.setScalar(scale);
    refreshPanel();
    requestAnimationFrame(placePanel);
  }

  function activateButton(id) {
    if (id.startsWith('scenario:')) {
      const select = $('scenarioSelect');
      select.value = id.slice('scenario:'.length);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (id.startsWith('mode:')) {
      document.querySelector(`.mode[data-mode="${id.slice('mode:'.length)}"]`)?.click();
    } else if (id === 'hil-confirm') {
      if ($('confirmBtn').classList.contains('show')) $('confirmBtn').click();
    } else if (id === 'run') {
      $('runBtn').click();
    } else if (id === 'reset') {
      $('resetBtn').click();
    } else if (id === 'estop') {
      if ($('estop').classList.contains('latched')) $('resetEstop').click();
      else $('estop').click();
    }
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function hitButton(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    panel.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObject(surface, false)[0];
    if (!hit?.uv) return null;
    const x = hit.uv.x * CANVAS_W;
    const y = (1 - hit.uv.y) * CANVAS_H;
    return buttons.find(button => x >= button.x && x <= button.x + button.w && y >= button.y && y <= button.y + button.h) || null;
  }

  renderer.domElement.addEventListener('pointerdown', event => {
    const button = hitButton(event);
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    activateButton(button.id);
  }, true);
  renderer.domElement.addEventListener('pointermove', event => {
    renderer.domElement.style.cursor = hitButton(event) ? 'pointer' : '';
  }, true);

  runtime.floatingPanel3D = { group: panel, surface, buttons: panel.userData.buttons };
  drawPanel(readState());
  requestAnimationFrame(placePanel);
})();
