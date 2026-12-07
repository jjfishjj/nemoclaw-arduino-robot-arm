#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { readFile } = require('node:fs/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const gameRoot = path.resolve(__dirname, '../../demos/blue-vial-browser-game');
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/three.min.js', ['three.min.js', 'text/javascript; charset=utf-8']],
  ['/scenarios.js', ['scenarios.js', 'text/javascript; charset=utf-8']],
  ['/floating-panels.js', ['floating-panels.js', 'text/javascript; charset=utf-8']],
]);

async function main() {
  const html = await readFile(path.join(gameRoot, 'index.html'), 'utf8');
  await readFile(path.join(gameRoot, 'three.min.js'));
  const scenarios = await readFile(path.join(gameRoot, 'scenarios.js'), 'utf8');
  const floatingPanels = await readFile(path.join(gameRoot, 'floating-panels.js'), 'utf8');
  assert.match(html, /<script\s+src=["']\.\/three\.min\.js["']/i, 'page must load its local Three.js runtime');
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=["']https?:\/\//i, 'page must not load external scripts');
  // Keep the real WebGL scene and state machine, but shorten mock waypoint timers for CI.
  const durations = html.match(/duration:(?:\d+(?:\.\d+)?|\.\d+)/g) || [];
  assert.equal(durations.length, 9, 'expected the nine mock waypoints to be present');
  const smokeHtml = html.replace(/duration:(?:\d+(?:\.\d+)?|\.\d+)/g, 'duration:0.04');
  assert.match(scenarios, /const SCENARIO_RUN_SECONDS = 4;/, 'scenario runtime should keep its normal four-second mock duration');
  assert.match(scenarios, /floating-panels\.js/, 'scenario boot should load the 3D floating control deck');
  assert.match(floatingPanels, /floating_control_panel_3d/, 'floating control deck must be a Three.js scene object');
  const smokeScenarios = scenarios.replace('const SCENARIO_RUN_SECONDS = 4;', 'const SCENARIO_RUN_SECONDS = 1.5;');

  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = files.get(pathname);
    if (!file) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    try {
      const body = file[0] === 'index.html'
        ? Buffer.from(smokeHtml)
        : file[0] === 'scenarios.js'
          ? Buffer.from(smokeScenarios)
          : await readFile(path.join(gameRoot, file[0]));
      res.writeHead(200, {
        'content-type': file[1],
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      res.end(body);
    } catch (error) {
      res.writeHead(500);
      res.end(String(error));
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_BIN || undefined,
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
      ],
    });
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    const pageErrors = [];
    const consoleErrors = [];
    const failedRequests = [];
    const externalRequests = [];
    const origin = `http://127.0.0.1:${server.address().port}`;
    const inspect3D = async groupName => page.evaluate(name => {
      const runtime = window.BlueVialRuntime;
      const scene = runtime.scene;
      const panel = scene.getObjectByName('floating_control_panel_3d');
      const group = name ? scene.getObjectByName(name) : null;
      const visible = object => {
        for (let current = object; current; current = current.parent) if (!current.visible) return false;
        return true;
      };
      let visibleMeshCount = 0;
      let panelMeshCount = 0;
      let groupMeshCount = 0;
      scene.traverse(object => { if (object.isMesh && visible(object)) visibleMeshCount += 1; });
      if (panel) panel.traverse(object => { if (object.isMesh && visible(object)) panelMeshCount += 1; });
      if (group) group.traverse(object => { if (object.isMesh && visible(object)) groupMeshCount += 1; });
      return {
        activeScenario: runtime.activeScenario,
        panelVisible: !!panel && panel.visible,
        panelMeshCount,
        groupVisible: group ? group.visible : null,
        groupMeshCount,
        visibleMeshCount,
        triangles: runtime.renderer.info.render.triangles,
      };
    }, groupName);
    const click3DButton = async id => {
      const point = await page.evaluate(buttonId => {
        const runtime = window.BlueVialRuntime;
        const panel = runtime.scene.getObjectByName('floating_control_panel_3d');
        const surface = panel.getObjectByName('floating_control_panel_surface_3d');
        const dimensions = panel.userData;
        const button = dimensions.buttons.find(item => item.id === buttonId);
        if (!button) throw new Error(`3D panel button not found: ${buttonId}`);
        panel.updateMatrixWorld(true);
        runtime.camera.updateMatrixWorld(true);
        const geometry = surface.geometry.parameters;
        const local = new runtime.THREE.Vector3(
          ((button.x + button.w / 2) / dimensions.canvasWidth - 0.5) * geometry.width,
          (0.5 - (button.y + button.h / 2) / dimensions.canvasHeight) * geometry.height,
          0,
        );
        const world = surface.localToWorld(local).project(runtime.camera);
        const bounds = runtime.renderer.domElement.getBoundingClientRect();
        return {
          x: bounds.left + (world.x * 0.5 + 0.5) * bounds.width,
          y: bounds.top + (-world.y * 0.5 + 0.5) * bounds.height,
        };
      }, id);
      await page.mouse.click(point.x, point.y);
    };

    page.on('pageerror', error => pageErrors.push(error.stack || error.message));
    page.on('console', message => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('requestfailed', request => {
      failedRequests.push(`${request.url()}: ${request.failure()?.errorText || 'request failed'}`);
    });
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.protocol !== 'data:' && url.origin !== origin) externalRequests.push(request.url());
    });

    const response = await page.goto(origin, { waitUntil: 'load', timeout: 15000 });
    assert.equal(response.status(), 200, 'game page should return HTTP 200');
    await page.waitForFunction(() => {
      const canvas = document.querySelector('#viewport canvas');
      return canvas && canvas.width > 0 && canvas.height > 0;
    }, null, { timeout: 10000 });
    await page.waitForFunction(() => {
      const runtime = window.BlueVialRuntime;
      const panel = runtime?.scene.getObjectByName('floating_control_panel_3d');
      return panel?.visible && runtime.renderer.info.render.triangles > 0;
    }, null, { timeout: 10000 });
    const blue3D = await inspect3D(null);
    assert.equal(blue3D.activeScenario, 'blue-vial');
    assert.equal(blue3D.panelVisible, true, 'the in-scene 3D control panel should be visible');
    assert.ok(blue3D.panelMeshCount >= 2, 'the floating panel should contain rendered 3D meshes');
    assert.ok(blue3D.visibleMeshCount > 10 && blue3D.triangles > 100, 'Blue Vial scene should render visible 3D geometry');
    assert.match(await page.locator('#statusBadge').textContent(), /READY \/ MOCK/);
    assert.equal(await page.locator('#bboxToggle').textContent(), '□ BBOX ON');
    assert.deepEqual(
      await page.locator('#scenarioSelect option').evaluateAll(options => options.map(option => [option.value, option.textContent.trim()])),
      [
        ['blue-vial', 'Blue Vial · 藥瓶抓取'],
        ['delivery', '餐飲配送 · 送餐機器人'],
        ['laser-coating', '半導體實驗室 · 雷射鍍膜'],
      ],
      'all three mock scenarios should be selectable',
    );

    await page.locator('#lightRange').evaluate(element => {
      element.value = '710';
      element.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal((await page.locator('#lightVal').textContent()).trim(), '710 lx');

    await page.locator('#bboxToggle').click();
    assert.equal(await page.locator('#bbox').evaluate(element => getComputedStyle(element).display), 'none');
    await page.locator('#bboxToggle').click();
    assert.notEqual(await page.locator('#bbox').evaluate(element => getComputedStyle(element).display), 'none');

    await page.locator('#runBtn').click();
    await page.waitForFunction(
      () => document.querySelector('#statusBadge').textContent.includes('COMPLETE'),
      null,
      { timeout: 30000 },
    );
    assert.equal((await page.locator('#pickCount').textContent()).trim(), '01');
    assert.equal((await page.locator('#stepCounter').textContent()).trim(), '6 / 6');

    await click3DButton('mode:HIL');
    assert.equal(await page.locator('#confirmBtn').isVisible(), true);
    await click3DButton('run');
    assert.match(await page.locator('#toast').textContent(), /HIL 模式需要先確認/);
    await click3DButton('hil-confirm');
    await click3DButton('run');
    await page.waitForFunction(
      () => document.querySelector('#statusBadge').textContent.includes('RUNNING'),
      null,
      { timeout: 2000 },
    );
    await click3DButton('estop');
    await page.waitForFunction(
      () => document.querySelector('#statusBadge').textContent.includes('E-STOP LATCHED'),
      null,
      { timeout: 2000 },
    );
    assert.equal(await page.locator('#estop').evaluate(element => element.classList.contains('latched')), true);
    await click3DButton('run');
    assert.match(await page.locator('#toast').textContent(), /急停鎖存中/);
    await click3DButton('estop');
    assert.equal(await page.locator('#estop').evaluate(element => element.classList.contains('latched')), false);
    assert.match(await page.locator('#statusBadge').textContent(), /HIL \/ READY · MOCK/);

    await click3DButton('scenario:delivery');
    await page.waitForFunction(() => {
      const runtime = window.BlueVialRuntime;
      const group = runtime.scene.getObjectByName('delivery_mock_scene');
      return document.querySelector('#scenarioSelect').value === 'delivery' && group?.visible && runtime.renderer.info.render.triangles > 0;
    }, null, { timeout: 3000 });
    const delivery3D = await inspect3D('delivery_mock_scene');
    assert.equal(delivery3D.activeScenario, 'delivery');
    assert.equal(delivery3D.groupVisible, true, 'delivery 3D group should be visible when selected');
    assert.ok(delivery3D.groupMeshCount >= 20, 'delivery scenario should render its robot, route, obstacle, and table meshes');
    assert.equal((await page.locator('.target-name').textContent()).trim(), 'MEAL TRAY');
    assert.match(await page.locator('.footer-right .warning').textContent(), /NO REAL DELIVERY/);
    assert.match(await page.locator('.mock-note').textContent(), /沒有真實導航/);
    await click3DButton('run');
    assert.match(await page.locator('#toast').textContent(), /HIL 模式需要先確認/);
    await click3DButton('hil-confirm');
    const deliveryStart = await page.evaluate(() => window.BlueVialRuntime.scene.getObjectByName('mock_food_delivery_robot').position.toArray());
    await click3DButton('run');
    await page.waitForFunction(() => document.querySelector('#statusBadge').textContent.includes('RUNNING'), null, { timeout: 2000 });
    await page.waitForTimeout(250);
    const deliveryMoved = await page.evaluate(() => window.BlueVialRuntime.scene.getObjectByName('mock_food_delivery_robot').position.toArray());
    const deliveryDistance = Math.hypot(...deliveryMoved.map((value, index) => value - deliveryStart[index]));
    assert.ok(deliveryDistance > 0.05, `delivery robot should move in the 3D scene (delta ${deliveryDistance})`);
    await page.waitForFunction(
      () => document.querySelector('#statusBadge').textContent.includes('COMPLETE'),
      null,
      { timeout: 7000 },
    );
    assert.equal((await page.locator('#phaseMetric').textContent()).trim(), '完成');
    assert.equal((await page.locator('#stepCounter').textContent()).trim(), '4 / 4');
    assert.equal((await page.locator('#pickCount').textContent()).trim(), '01');

    await click3DButton('scenario:laser-coating');
    await page.waitForFunction(() => {
      const runtime = window.BlueVialRuntime;
      const group = runtime.scene.getObjectByName('laser_coating_mock_scene');
      return document.querySelector('#scenarioSelect').value === 'laser-coating' && group?.visible && runtime.renderer.info.render.triangles > 0;
    }, null, { timeout: 3000 });
    const laser3D = await inspect3D('laser_coating_mock_scene');
    assert.equal(laser3D.activeScenario, 'laser-coating');
    assert.equal(laser3D.groupVisible, true, 'laser-lab 3D group should be visible when selected');
    assert.ok(laser3D.groupMeshCount >= 15, 'laser-lab scenario should render wafer and gantry meshes');
    assert.equal(await page.evaluate(() => !!window.BlueVialRuntime.scene.getObjectByName('mock_silicon_wafer')), true);
    assert.equal((await page.locator('.target-name').textContent()).trim(), 'SILICON WAFER');
    assert.match(await page.locator('.footer-right .warning').textContent(), /NO LASER.*NO MATERIAL PROCESS/);
    assert.match(await page.locator('.mock-note').textContent(), /沒有雷射發射、材料沉積/);
    const laserHeadStart = await page.evaluate(() => window.BlueVialRuntime.scene.getObjectByName('mock_laser_gantry_head').position.x);
    await click3DButton('run');
    assert.match(await page.locator('#toast').textContent(), /HIL 模式需要先確認/);
    await click3DButton('hil-confirm');
    await click3DButton('run');
    await page.waitForFunction(
      () => document.querySelector('#statusBadge').textContent.includes('RUNNING'),
      null,
      { timeout: 2000 },
    );
    await page.waitForTimeout(250);
    const laserHeadDuringRun = await page.evaluate(() => window.BlueVialRuntime.scene.getObjectByName('mock_laser_gantry_head').position.x);
    const laserBeamVisible = await page.evaluate(() => window.BlueVialRuntime.scene.getObjectByName('mock_laser_gantry_head').children.some(object => object.isMesh && object.material?.color?.getHex() === 0xff3d62 && object.visible));
    assert.ok(Math.abs(laserHeadDuringRun - laserHeadStart) > 0.05, 'laser gantry head should move in the 3D scene');
    assert.equal(laserBeamVisible, true, 'visual-only laser beam should appear during the mock run');
    await click3DButton('estop');
    await page.waitForFunction(
      () => document.querySelector('#statusBadge').textContent.includes('E-STOP LATCHED'),
      null,
      { timeout: 2000 },
    );
    assert.equal(await page.locator('#estop').evaluate(element => element.classList.contains('latched')), true);
    await page.locator('#runBtn').click();
    assert.match(await page.locator('#toast').textContent(), /急停鎖存中/);
    await page.locator('#resetEstop').click();
    assert.equal(await page.locator('#estop').evaluate(element => element.classList.contains('latched')), false);
    await click3DButton('hil-confirm');
    await click3DButton('run');
    await page.waitForFunction(
      () => document.querySelector('#statusBadge').textContent.includes('COMPLETE'),
      null,
      { timeout: 7000 },
    );
    assert.equal((await page.locator('#stepCounter').textContent()).trim(), '4 / 4');
    assert.equal((await page.locator('#pickCount').textContent()).trim(), '01');
    await click3DButton('reset');
    await page.waitForFunction(() => document.querySelector('#stepCounter').textContent.trim() === '0 / 4', null, { timeout: 2000 });
    assert.match(await page.locator('#statusBadge').textContent(), /READY/);

    await click3DButton('scenario:blue-vial');
    await page.waitForFunction(() => document.querySelector('#scenarioSelect').value === 'blue-vial', null, { timeout: 2000 });
    await click3DButton('mode:SIL');
    assert.equal(await page.locator('.mode.active').getAttribute('data-mode'), 'SIL');
    assert.equal((await page.locator('.target-name').textContent()).trim(), 'BLUE VIAL');
    assert.match(await page.locator('.mock-note').textContent(), /未執行 Isaac Sim/);

    assert.deepEqual(pageErrors, [], 'page should not throw JavaScript exceptions');
    assert.deepEqual(consoleErrors, [], 'browser console should not report errors');
    assert.deepEqual(failedRequests, [], 'all local page assets should load');
    assert.deepEqual(externalRequests, [], 'game runtime should not fetch external resources');
    console.log('PASS: Chromium verified visible 3D meshes, clickable floating-panel controls, delivery and laser animations, HIL gates, and E-STOP.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
