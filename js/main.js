import * as THREE from "../vendor/three.module.js";

/* ==========================================================================
   NEON FRONTIER — GAMEPLAY SCRIPT
   Module map:
   01. DOM references and renderer
   02. Scene, lighting and materials
   03. Environment generation
   04. First-person weapon
   05. Enemy units
   06. Player state and HUD
   07. Input, deployment and reload
   08. Shooting and hit detection
   09. Mobile controls and resize
   10. Main update / render loop
   ========================================================================== */

/* --------------------------------------------------------------------------
   01 — DOM references and renderer
   -------------------------------------------------------------------------- */
const $ = (selector) => document.querySelector(selector);
const canvas = $("#view");

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
});

renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

/* --------------------------------------------------------------------------
   02 — Scene, camera, lighting and reusable materials
   -------------------------------------------------------------------------- */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x071522);
scene.fog = new THREE.FogExp2(0x071522, 0.012);

const camera = new THREE.PerspectiveCamera(
  74,
  innerWidth / innerHeight,
  0.08,
  450,
);
camera.position.set(0, 1.7, 12);
scene.add(camera);

// Ambient sky light and directional moonlight establish the night palette.
scene.add(new THREE.HemisphereLight(0x8bb8dc, 0x17202a, 1.45));

const moon = new THREE.DirectionalLight(0x9bc9ff, 2.2);
moon.position.set(-35, 55, 25);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
moon.shadow.camera.left = -90;
moon.shadow.camera.right = 90;
moon.shadow.camera.top = 90;
moon.shadow.camera.bottom = -90;
scene.add(moon);

// Material factory: color, emissive color, metalness and roughness.
const mat = (color, emissive = 0, metalness = 0, roughness = 0.8) =>
  new THREE.MeshStandardMaterial({
    color,
    emissive,
    metalness,
    roughness,
  });

const M = {
  road: mat(0x151f2a),
  concrete: mat(0x293744),
  dark: mat(0x101b27, 0, 0.55, 0.45),
  glass: mat(0x0d3044, 0x062438, 0.45, 0.2),
  cyan: mat(0x43dfff, 0x0785ad, 0, 0.4),
  amber: mat(0xffbd69, 0x9a3c05),
  ground: mat(0x111c27),
};

// Shared geometry helper for the city blocks and architectural details.
function createBox(width, height, depth, material, x, y, z) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    material,
  );

  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

/* --------------------------------------------------------------------------
   03 — Procedural environment: street, buildings and street lights
   -------------------------------------------------------------------------- */
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(260, 260),
  M.ground,
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.08;
scene.add(floor);

createBox(18, 0.15, 150, M.road, 0, 0, -35);

// Amber road-edge markings.
for (const x of [-5.5, 5.5]) {
  createBox(0.12, 0.025, 150, M.amber, x, 0.02, -35);
}

// Fixed seed keeps the city layout consistent between launches.
let seed = 2049;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

// Main street buildings with individually generated illuminated windows.
for (const side of [-1, 1]) {
  for (let index = 0; index < 15; index++) {
    const z = 12 - index * 8.5;
    const width = 7 + random() * 5;
    const height = 9 + random() * 25;
    const depth = 6 + random() * 5;
    const x = side * (13 + random() * 3);

    createBox(width, height, depth, M.dark, x, height / 2, z);
    createBox(
      width + 0.12,
      0.22,
      depth + 0.12,
      M.concrete,
      x,
      height + 0.1,
      z,
    );

    const columns = Math.max(2, Math.floor(width / 1.35));
    const rows = Math.max(2, Math.floor(height / 2.1));

    for (let column = 0; column < columns; column++) {
      for (let row = 0; row < rows; row++) {
        if (random() <= 0.32) continue;

        const windowMaterial = random() > 0.82 ? M.amber : M.glass;
        const windowX =
          x - width / 2 + 0.8 + column * ((width - 1.3) / columns);
        const windowY = 0.95 + row * ((height - 1.4) / rows);

        createBox(
          0.48,
          0.78,
          0.035,
          windowMaterial,
          windowX,
          windowY,
          z - depth / 2 - 0.025,
        );
      }
    }

    if (index % 3 === 0) {
      createBox(
        width * 0.55,
        0.14,
        0.14,
        M.cyan,
        x,
        height * 0.72,
        z - depth / 2 - 0.13,
      );
    }
  }
}

// Repeating roadside barriers, poles and cyan light sources.
for (let z = 18; z > -115; z -= 13) {
  for (const side of [-1, 1]) {
    createBox(0.35, 1.15, 4, M.concrete, side * 7.8, 0.55, z);
    createBox(0.09, 5, 0.09, M.dark, side * 10.2, 2.5, z);

    const streetLight = new THREE.PointLight(0x21cfff, 7, 11);
    streetLight.position.set(side * 9.5, 4.5, z);
    scene.add(streetLight);
  }
}

// Distant skyline silhouettes add depth beyond the playable street.
for (let index = 0; index < 30; index++) {
  const x = (random() - 0.5) * 190;
  const z = -115 - random() * 35;
  const height = 12 + random() * 55;

  createBox(5 + random() * 8, height, 5, M.dark, x, height / 2, z);
}

/* --------------------------------------------------------------------------
   04 — First-person energy rifle
   -------------------------------------------------------------------------- */
const gun = new THREE.Group();
camera.add(gun);

const gunMaterial = mat(0x202d39, 0, 0.8, 0.28);

function createGunBox(width, height, depth, material, x, y, z) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    material,
  );
  mesh.position.set(x, y, z);
  gun.add(mesh);
}

createGunBox(0.23, 0.2, 0.75, gunMaterial, 0.34, -0.29, -0.72);

const barrel = new THREE.Mesh(
  new THREE.CylinderGeometry(0.055, 0.07, 0.48, 12),
  M.dark,
);
barrel.rotation.x = Math.PI / 2;
barrel.position.set(0.34, -0.25, -1.25);
gun.add(barrel);

createGunBox(0.09, 0.06, 0.42, M.cyan, 0.34, -0.17, -0.77);
createGunBox(0.13, 0.28, 0.16, M.dark, 0.34, -0.48, -0.55);

/* --------------------------------------------------------------------------
   05 — Enemy drone creation and runtime data
   -------------------------------------------------------------------------- */
const enemies = [];
const enemyGeometry = new THREE.IcosahedronGeometry(0.72, 1);

for (let index = 0; index < 5; index++) {
  const drone = new THREE.Group();
  drone.position.set(
    (index % 2 ? 1 : -1) * (3 + random() * 3),
    1.5,
    -23 - index * 13,
  );
  scene.add(drone);

  const core = new THREE.Mesh(
    enemyGeometry,
    mat(0x3b1720, 0x5d0714, 0.65, 0.3),
  );
  drone.add(core);

  const eye = new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 12, 8),
    M.amber,
  );
  eye.position.set(0, 0.08, -0.64);
  drone.add(eye);

  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.08, 0.18),
      M.dark,
    );
    wing.position.set(side * 0.78, 0.1, 0);
    drone.add(wing);
  }

  drone.add(new THREE.PointLight(0xff2b42, 5, 8));

  enemies.push({
    group: drone,
    health: 3,
    alive: true,
    phase: random() * 6,
    speed: 1 + random() * 0.5,
  });
}

/* Build a repeating 360-degree heading tape. The tape moves beneath a fixed needle. */
const compassTape = $("#compassTape");
compassTape.innerHTML = Array.from({ length: 145 }, (_, index) => {
  const degree = index * 5;
  const x = degree * 2;
  const cardinal = { 0: "N", 90: "E", 180: "S", 270: "W", 360: "N" }[degree];
  if (cardinal) return '<span style="left:' + x + 'px">' + cardinal + '</span>';
  if (degree % 30 === 0) return '<b style="left:' + x + 'px">' + String(degree).padStart(3, "0") + '</b>';
  return '<i class="' + (degree % 10 === 0 ? "major" : "") + '" style="left:' + x + 'px"></i>';
}).join("");

/* --------------------------------------------------------------------------
   06 — Player state, raycaster and HUD synchronization
   -------------------------------------------------------------------------- */
const raycaster = new THREE.Raycaster();
const keys = {};

let active = false;
let health = 100;
let ammo = 30;
let reloading = false;
let fireCooldown = 0;
let yaw = 0;
let pitch = 0;
let verticalVelocity = 0;
let onGround = true;
let touchX = 0;
let touchY = 0;

// Keep all visible HUD values synchronized in one place.
function updateHud() {
  const eliminated = enemies.filter((enemy) => !enemy.alive).length;
  $("#hp").textContent = health;
  $("#bullets").textContent = ammo;
  $("#count").textContent = eliminated + " / " + enemies.length;

  $("#healthSegments").querySelectorAll("i").forEach((segment, index) => {
    segment.classList.toggle("off", index >= Math.ceil(health / 10));
  });
  $(".health-readout").classList.toggle("critical", health <= 30);

  $("#objectivePips").querySelectorAll("i").forEach((pip, index) => {
    pip.classList.toggle("done", index < eliminated);
  });

  $("#ammoReadout").classList.toggle("low", ammo <= 8);
  $("#ammoCue").classList.toggle("show", ammo <= 8);
  $("#ammoCue").classList.toggle("urgent", ammo <= 3);

  $("#ammoPips").innerHTML = Array.from({ length: 30 }, (_, index) =>
    '<i class="' + (index >= ammo ? "off" : "") + '"></i>',
  ).join("");

  const heading = ((THREE.MathUtils.radToDeg(yaw) % 360) + 360) % 360;
  $("#heading").textContent = String(Math.round(heading)).padStart(3, "0") + "°";
  $("#compassTape").style.transform =
    "translateX(calc(-720px - " + heading * 2 + "px))";
}

// Short-lived combat feedback message.
let toastTimer;
function showToast(message) {
  const toastElement = $("#toast");
  toastElement.textContent = message;
  toastElement.classList.add("show");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastElement.classList.remove("show");
  }, 1800);
}

let radioTimer;
function showRadio(message, speaker = "COMMAND") {
  $("#radioCaption b").textContent = speaker;
  $("#radioText").textContent = message;
  $("#radioCaption").classList.add("show");
  clearTimeout(radioTimer);
  radioTimer = setTimeout(() => $("#radioCaption").classList.remove("show"), 3200);
}

function addKillFeed(message) {
  const feed = $("#killFeed");
  const line = document.createElement("div");
  line.innerHTML = '<b>HOSTILE</b> ' + message + ' <em>CONFIRMED</em>';
  feed.prepend(line);
  while (feed.children.length > 3) feed.lastElementChild.remove();
  setTimeout(() => line.remove(), 5200);
}

/* --------------------------------------------------------------------------
   07 — Deployment, pointer lock, keyboard and reload
   -------------------------------------------------------------------------- */
function startGame() {
  active = true;
  $("#overlay").classList.add("hide");
  $("#hud").classList.add("active");

  if (innerWidth > 760) {
    canvas.requestPointerLock?.();
  }

  showToast("进入第 07 区 · 开始行动");
  showRadio("你已抵达港区外环。清除所有敌对单位。");
}

$("#start").addEventListener("click", startGame);

// ESC releases pointer lock; return to the briefing screen.
document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement !== canvas && active) {
    active = false;
    $("#hud").classList.remove("active");
    $("#overlay").classList.remove("hide");
  }
});

// Mouse movement controls first-person camera orientation.
document.addEventListener("mousemove", (event) => {
  if (document.pointerLockElement !== canvas) return;

  yaw -= event.movementX * 0.002;
  pitch = Math.max(
    -1.35,
    Math.min(1.35, pitch - event.movementY * 0.002),
  );
  camera.rotation.set(pitch, yaw, 0, "YXZ");
});

// Keyboard state is read by the frame loop.
addEventListener("keydown", (event) => {
  keys[event.code] = true;

  if (event.code === "KeyR") reloadWeapon();

  if (event.code === "Space" && onGround) {
    verticalVelocity = 6.2;
    onGround = false;
  }
});

addEventListener("keyup", (event) => {
  keys[event.code] = false;
});

// Reload restores the magazine after a short animation delay.
function reloadWeapon() {
  if (reloading || ammo === 30) return;

  reloading = true;
  showToast("正在更换能量匣…");

  setTimeout(() => {
    ammo = 30;
    reloading = false;
    updateHud();
  }, 1000);
}

/* --------------------------------------------------------------------------
   08 — Shooting, raycast hit detection and mission completion
   -------------------------------------------------------------------------- */
function shoot() {
  if (!active || fireCooldown > 0 || reloading) return;

  if (ammo <= 0) {
    showToast("弹药耗尽 · 按 R 换弹");
    return;
  }

  ammo--;
  fireCooldown = 0.16;

  // Small recoil pulse on the first-person weapon.
  gun.position.z = 0.1;
  setTimeout(() => {
    gun.position.z = 0;
  }, 55);

  // Cast from the center of the screen and test living enemy drones.
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const livingDrones = enemies.filter((enemy) => enemy.alive);
  const intersections = raycaster.intersectObjects(
    livingDrones.map((enemy) => enemy.group),
    true,
  );

  if (intersections.length > 0) {
    const hitObject = intersections[0].object;
    const target = livingDrones.find(
      (enemy) =>
        enemy.group === hitObject || enemy.group.children.includes(hitObject),
    );

    if (target) {
      target.health--;

      $("#hit").classList.add("show");
      setTimeout(() => $("#hit").classList.remove("show"), 100);

      if (target.health <= 0) {
        target.alive = false;
        target.group.visible = false;

        const eliminated = enemies.filter((enemy) => !enemy.alive).length;
        addKillFeed("UNIT " + String(eliminated).padStart(2, "0"));
        showToast(
          eliminated === enemies.length
            ? "区域肃清 · 任务完成"
            : "敌方单位已清除",
        );
        showRadio(
          eliminated === enemies.length
            ? "区域内未检测到敌对信号。任务完成。"
            : "目标已确认摧毁。继续搜索剩余单位。",
        );

        if (eliminated === enemies.length) {
          active = false;
          $("#hud").classList.remove("active");
          $("#overlay").classList.remove("hide");
          $(".menu-kicker").textContent = "MISSION COMPLETE";
          $(".menu-content h1").innerHTML = "AREA<br><em>SECURED</em>";
          $("#start").querySelector("span").textContent = "再次部署";
          $("#start").querySelector("b").textContent = "REDEPLOY";
        }
      }
    }
  }

  updateHud();
}

// Desktop click: acquire pointer lock first, then fire.
canvas.addEventListener("click", () => {
  if (!active) {
    startGame();
    return;
  }

  if (document.pointerLockElement !== canvas && innerWidth > 760) {
    canvas.requestPointerLock?.();
    return;
  }

  shoot();
});

$("#fire").addEventListener("pointerdown", (event) => {
  event.preventDefault();
  shoot();
});

$("#reload").addEventListener("pointerdown", (event) => {
  event.preventDefault();
  reloadWeapon();
});

$("#jump").addEventListener("pointerdown", (event) => {
  event.preventDefault();
  if (onGround && active) {
    verticalVelocity = 6.2;
    onGround = false;
  }
});

/* --------------------------------------------------------------------------
   09 — Mobile virtual joystick and responsive canvas sizing
   -------------------------------------------------------------------------- */
const stick = $("#stick");
let touchIdentifier = null;

stick.addEventListener(
  "touchstart",
  (event) => {
    touchIdentifier = event.touches[0].identifier;
  },
  { passive: true },
);

stick.addEventListener(
  "touchmove",
  (event) => {
    for (const touch of event.changedTouches) {
      if (touch.identifier !== touchIdentifier) continue;

      const bounds = stick.getBoundingClientRect();
      touchX = Math.max(
        -1,
        Math.min(1, (touch.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2)),
      );
      touchY = Math.max(
        -1,
        Math.min(1, (touch.clientY - bounds.top - bounds.height / 2) / (bounds.height / 2)),
      );
    }
  },
  { passive: true },
);

function resetJoystick() {
  touchX = 0;
  touchY = 0;
  touchIdentifier = null;
}

stick.addEventListener("touchend", resetJoystick);
stick.addEventListener("touchcancel", resetJoystick);

// Update camera projection and renderer resolution after a viewport change.
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
});

/* --------------------------------------------------------------------------
   10 — Main gameplay loop: movement, drone AI, damage and rendering
   -------------------------------------------------------------------------- */
const clock = new THREE.Clock();

function updatePlayer(deltaTime) {
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const movement = new THREE.Vector3();

  if (keys.KeyW || touchY < -0.15) movement.add(forward);
  if (keys.KeyS || touchY > 0.15) movement.sub(forward);
  if (keys.KeyD || touchX > 0.15) movement.add(right);
  if (keys.KeyA || touchX < -0.15) movement.sub(right);

  if (movement.lengthSq() > 0) {
    const sprintMultiplier = keys.ShiftLeft ? 10 : 6;
    camera.position.add(movement.normalize().multiplyScalar(sprintMultiplier * deltaTime));
  }

  // Basic jump physics and ground collision.
  verticalVelocity -= 15 * deltaTime;
  camera.position.y += verticalVelocity * deltaTime;

  if (camera.position.y < 1.7) {
    camera.position.y = 1.7;
    verticalVelocity = 0;
    onGround = true;
  }

  // Keep the player inside the playable street corridor.
  camera.position.x = Math.max(-6, Math.min(6, camera.position.x));
  camera.position.z = Math.max(-108, Math.min(16, camera.position.z));
}

function updateWorldMarkers() {
  const markerLayer = $("#worldMarkers");
  if (markerLayer.children.length !== enemies.length) {
    markerLayer.innerHTML = enemies.map((_, index) =>
      '<div class="world-marker" data-enemy="' + index + '"><i></i><b>HOSTILE</b><span></span></div>',
    ).join("");
  }

  const markers = markerLayer.querySelectorAll(".world-marker");
  const viewWidth = innerWidth;
  const viewHeight = innerHeight;

  enemies.forEach((enemy, index) => {
    const marker = markers[index];
    if (!enemy.alive) {
      marker.style.display = "none";
      return;
    }

    marker.style.display = "block";
    const projected = enemy.group.position.clone().project(camera);
    const x = (projected.x * 0.5 + 0.5) * viewWidth;
    const y = (-projected.y * 0.5 + 0.5) * viewHeight;
    const visible = projected.z > -1 && projected.z < 1 &&
      x > 30 && x < viewWidth - 30 && y > 70 && y < viewHeight - 70;

    marker.classList.toggle("dim", !visible);
    marker.classList.toggle("offscreen", !visible);
    marker.style.left = Math.max(28, Math.min(viewWidth - 28, x)) + "px";
    marker.style.top = Math.max(75, Math.min(viewHeight - 75, y)) + "px";
    marker.querySelector("span").textContent =
      Math.round(camera.position.distanceTo(enemy.group.position)) + " M";
  });
}

function updateEnemies(deltaTime) {
  for (const enemy of enemies) {
    if (!enemy.alive) continue;

    enemy.phase += deltaTime;
    enemy.group.position.y = 1.5 + Math.sin(enemy.phase * 2) * 0.2;
    enemy.group.rotation.y += deltaTime * 0.65;

    // Drones slowly approach the player when within detection range.
    const dx = camera.position.x - enemy.group.position.x;
    const dz = camera.position.z - enemy.group.position.z;
    const distance = Math.hypot(dx, dz);

    if (distance < 18 && distance > 4) {
      enemy.group.position.x += (dx / distance) * enemy.speed * deltaTime * 0.45;
      enemy.group.position.z += (dz / distance) * enemy.speed * deltaTime * 0.45;
    }

    // Close-range contact applies periodic player damage.
    if (distance < 5 && Math.random() < deltaTime * 0.22) {
      health = Math.max(0, health - 5);
      $("#damage").classList.add("flash");
      $("#damageDirection").classList.add("show");
      $("#damageDirection").style.transform =
        "translate(-50%, -50%) rotate(" +
        (Math.atan2(dx, dz) * 180 / Math.PI) + "deg)";
      setTimeout(() => {
        $("#damage").classList.remove("flash");
        $("#damageDirection").classList.remove("show");
      }, 260);

      if (health === 0) {
        active = false;
        showToast("生命值耗尽");
        showRadio("生命体征丢失。任务中止。");
      }
    }
  }
}

function gameLoop() {
  requestAnimationFrame(gameLoop);

  const deltaTime = Math.min(clock.getDelta(), 0.04);
  fireCooldown = Math.max(0, fireCooldown - deltaTime);

  if (active) {
    updatePlayer(deltaTime);
    updateEnemies(deltaTime);
    updateWorldMarkers();

    // Subtle idle weapon movement keeps the view from feeling static.
    gun.position.y = Math.sin(performance.now() * 0.006) * 0.008;
    updateHud();
  }

  renderer.render(scene, camera);
}

updateHud();
gameLoop();
