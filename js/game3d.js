import * as THREE from 'three';

/*
 * Escape the Interview · 3D visual layer
 * 3D side-scrolling environment, character and interview-themed props,
 * and 3D versions of the existing obstacles / collectibles.
 * Game rules and collision detection remain in the original game.js.
 */

(() => {
    'use strict';

    const canvas = document.getElementById('game3dCanvas');
    const wrap = document.querySelector('.game-canvas-wrap');
    if (!canvas || !wrap) return;

    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: window.devicePixelRatio <= 1.5,
            alpha: false,
            preserveDrawingBuffer: true,
            powerPreference: 'high-performance'
        });
    } catch (error) {
        canvas.style.display = 'none';
        console.warn('[Escape the Interview] WebGL unavailable. Keeping the 2D renderer.', error);
        return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Slightly lower exposure than before — the old value clipped highlights
    // on light facades and skin into flat, poster-like color. This keeps
    // shadow detail and gives materials actual tonal range.
    renderer.toneMappingExposure = 0.98;
    renderer.shadowMap.enabled = true;
    // Soft (PCSS-style) shadows instead of hard PCF — this alone is most of
    // the difference between "rendered toy" and "photographed scene".
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8a93a0);
    scene.fog = new THREE.Fog(0x8a93a0, 22, 62);

    // Keep the camera orthographic, with a slight downward viewing angle.
    const CAMERA_TILT_HEIGHT = 4.0;
    // How far behind the farthest background building the sun sprite sits.
    // Far buildings can reach z ≈ -29.3, so this must be well past that.
    const SUN_Z = -34;
    // Background towers sit lower than before so open sky shows above
    // the skyline instead of buildings filling the frame edge-to-edge.
    const FAR_BUILDING_SINK = 1.3;

const ROAD_LANE_Z = 0.7;
const ROAD_CENTER_Z = -0.1;
const ROAD_DEPTH = 7.0;
const MAX_DOOR_SWING = 1.15;

const camera = new THREE.OrthographicCamera(-10, 10, 5, -5, 0.1, 120);
camera.position.set(0, CAMERA_TILT_HEIGHT, 32);
camera.lookAt(0, 0, 0);

    const clock = new THREE.Clock();
    const environment = new THREE.Group();
    const worldItems = new THREE.Group();
    const characterLayer = new THREE.Group();
    scene.add(environment, worldItems, characterLayer);

    const obstacleMeshes = new Map();
    const coinMeshes = new Map();
    const powerMeshes = new Map();
    const doorMeshes = new Map();

    let currentLayout = '';
    let layout = null;
    let player = null;
    let playerShadow = null;
    let shieldVisual = null;
    let groundMarkers = [];
    let ambientLight;
    let keyLight;
    let fillLight;
    let skyMesh;
    let skyMaterial;
    let roadMaterial;
    let curbMaterial;
    let roadSheenMaterial;
    let sidewalkMaterial;
    let sunSprite;
    let sunTargetX = 0, sunTargetY = 0, sunTargetScale = 6, sunTargetOpacity = 0;
    let sunCurX = 0, sunCurY = 0, sunCurScale = 6, sunCurOpacity = 0;
    let lastSunTime = 0;
    let activeThemeIndex = -1;
    let buildingMaterials = [];
    let windowMaterials = [];
    let lampMaterials = [];
    let sceneryTracks = [];

    // The four original rounds keep their own time-of-day identity.
    // Palette kept deliberately muted and desaturated versus before — a
    // bright pastel sky was competing with the runner for attention. Fog
    // starts closer so distant buildings recede instead of glowing.
    const ROUND_THEMES = [
        {
            name: 'Morning',
            // Clear, cool dawn with a soft warm band at the horizon — bright
            // enough to read easily, muted enough not to fight the runner.
            skyTop: '#6f83a0', skyMid: '#a3b0bc', horizon: '#dcbb8a',
            fog: '#9aa1a8', background: '#8f9aa6',
            hemi: '#d7dee3', groundLight: '#4a4951', sunlight: '#f0dcae',
            sunIntensity: 1.4, buildingTint: '#9aa0a6', road: '#6b7379',
            curb: '#8b8d89', sheen: '#a08e78', windowGlow: 0.14,
            lampGlow: 0.06, stars: false, solarX: 0.76, solarY: 0.58,
            solarColor: '#f8e4b8', solarRadius: 38,
            fogNear: 24, fogFar: 80
        },
        {
            name: 'Afternoon',
            // Warm, sunlit afternoon — golden-yellow cast on sky, light and ground.
            skyTop: '#5a8aa8', skyMid: '#b7c37e', horizon: '#eccf6e',
            fog: '#a3a088', background: '#8c9a7c',
            hemi: '#f0e7b8', groundLight: '#52503f', sunlight: '#ffe79a',
            sunIntensity: 1.7, buildingTint: '#a39d82', road: '#75756a',
            curb: '#8f8a72', sheen: '#c0a665', windowGlow: 0.06,
            lampGlow: 0.03, stars: false, solarX: 0.6, solarY: 0.48,
            solarColor: '#ffe68a', solarRadius: 60,
            fogNear: 26, fogFar: 84
        },
        {
            name: 'Evening',
            // Deep golden hour: low orange sun, warm horizon band, cooling upper sky.
            skyTop: '#223358', skyMid: '#8c5a6c', horizon: '#dd8a52',
            fog: '#6e5f68', background: '#4c5268',
            hemi: '#a08f92', groundLight: '#2e2c38', sunlight: '#ff9d5e',
            sunIntensity: 1.25, buildingTint: '#827c8a', road: '#5e636e',
            curb: '#595e6a', sheen: '#b07a5a', windowGlow: 0.7,
            lampGlow: 0.6, stars: false, solarX: 0.80, solarY: 0.58,
            solarColor: '#ff9752', solarRadius: 64,
            fogNear: 28, fogFar: 88
        },
        {
            name: 'Late Evening',
            // Early night: dark navy sky, crescent moon, more stars, strong warm window/lamp glow.
            skyTop: '#0b1526', skyMid: '#1c2a42', horizon: '#3a4358',
            fog: '#2a3342', background: '#182236',
            hemi: '#7e8da4', groundLight: '#1a1e2c', sunlight: '#93a8cf',
            sunIntensity: 0.6, buildingTint: '#767f8d', road: '#515a67',
            curb: '#3e4552', sheen: '#656f80', windowGlow: 0.85,
            lampGlow: 0.95, stars: true, solarX: 0.82, solarY: 0.22,
            solarColor: '#dce4fa', solarRadius: 28,
            fogNear: 32, fogFar: 92
        }
    ];

    const mat = (color, roughness = 0.7, metalness = 0) => new THREE.MeshStandardMaterial({
        color, roughness, metalness
    });

    function makeCanvasTexture(draw, width = 1024, height = 512) {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        const g = c.getContext('2d');
        draw(g, width, height);
        const texture = new THREE.CanvasTexture(c);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
        return texture;
    }

    function glassTexture(seed = 0) {
        return makeCanvasTexture((g, w, h) => {
            const gradient = g.createLinearGradient(0, 0, w, h);
            gradient.addColorStop(0, '#172638');
            gradient.addColorStop(0.42, '#496171');
            gradient.addColorStop(1, '#172b3a');
            g.fillStyle = gradient;
            g.fillRect(0, 0, w, h);

            // The seed phase-shifts which windows read as lit/warm/dark, so
            // every glass tower doesn't share the exact same window pattern —
            // a skyline of identical facades is an obvious copy-paste tell.
            const phase = seed * 37.1;
            const cols = 24;
            const rows = 10;
            const cw = w / cols;
            const rh = h / rows;
            for (let y = 0; y < rows; y++) {
                for (let x = 0; x < cols; x++) {
                    const windowSeed = Math.abs(Math.sin((x + 1) * 17.13 + (y + 2) * 9.71 + phase));
                    const inset = 4;
                    const lit = windowSeed > 0.69;
                    const warm = windowSeed > 0.84;
                    g.fillStyle = warm
                        ? `rgba(255, 204, 145, ${0.27 + windowSeed * 0.48})`
                        : lit
                            ? `rgba(174, 211, 235, ${0.2 + windowSeed * 0.25})`
                            : `rgba(16, 30, 43, ${0.38 + windowSeed * 0.22})`;
                    g.fillRect(x * cw + inset, y * rh + inset, cw - inset * 2, rh - inset * 2);
                    g.fillStyle = 'rgba(255,255,255,0.10)';
                    g.fillRect(x * cw + inset, y * rh + inset, 2, rh - inset * 2);
                }
            }

            // Mullions and floor plates — thinner and less opaque than before,
            // so the grid reads as recessed metal framing rather than a bold
            // outline drawn on top of the glass.
            g.strokeStyle = 'rgba(8,18,29,0.58)';
            g.lineWidth = 5;
            for (let x = 0; x <= cols; x++) {
                g.beginPath(); g.moveTo(x * cw, 0); g.lineTo(x * cw, h); g.stroke();
            }
            for (let y = 0; y <= rows; y++) {
                g.beginPath(); g.moveTo(0, y * rh); g.lineTo(w, y * rh); g.stroke();
            }
            g.strokeStyle = 'rgba(230,239,246,0.18)';
            g.lineWidth = 2;
            for (let y = 1; y < rows; y += 2) {
                g.beginPath(); g.moveTo(0, y * rh); g.lineTo(w, y * rh); g.stroke();
            }
        });
    }

    function brandTexture(name) {
        const label = String(name).toLowerCase();
        return makeCanvasTexture((g, w, h) => {
            g.fillStyle = '#101923';
            g.fillRect(0, 0, w, h);
            g.fillStyle = 'rgba(255,255,255,0.07)';
            g.fillRect(0, h - 12, w, 12);
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.font = '800 156px Arial Black, Arial, sans-serif';

            if (label === 'google') {
                const letters = [
                    ['G', '#4285F4'], ['o', '#EA4335'], ['o', '#FBBC05'],
                    ['g', '#4285F4'], ['l', '#34A853'], ['e', '#EA4335']
                ];
                let total = 0;
                letters.forEach(([ch]) => total += g.measureText(ch).width);
                let x = (w - total) / 2;
                g.textAlign = 'left';
                for (const [ch, color] of letters) {
                    g.fillStyle = color;
                    g.fillText(ch, x, h * 0.5);
                    x += g.measureText(ch).width;
                }
            } else {
                const styles = {
                    amazon: '#f5f5f2', meta: '#62a9ff', nvidia: '#8bd34b',
                    openai: '#f3f5f7', netflix: '#e34b50', github: '#f0f0ed',
                    apple: '#f0f0ed', uber: '#f0f0ed', tesla: '#f0f0ed',
                    zomato: '#e23744', swiggy: '#fc8019'
                };
                const displayNames = {
                    amazon: 'amazon', meta: 'Meta', nvidia: 'NVIDIA',
                    openai: 'OpenAI', netflix: 'Netflix', uber: 'Uber',
                    tesla: 'TESLA', zomato: 'zomato', swiggy: 'Swiggy'
                };
                g.fillStyle = styles[label] || '#f3f5f7';
                const display = label === 'apple' ? '' : (displayNames[label] || name);
                if (display) g.fillText(display, w / 2, h * 0.47, w * 0.9);
                if (label === 'amazon') {
                    g.strokeStyle = '#f2a34a';
                    g.lineWidth = 11;
                    g.lineCap = 'round';
                    g.beginPath();
                    g.moveTo(w * 0.34, h * 0.73);
                    g.quadraticCurveTo(w * 0.53, h * 0.88, w * 0.7, h * 0.7);
                    g.stroke();
                    g.beginPath();
                    g.moveTo(w * 0.66, h * 0.68);
                    g.lineTo(w * 0.73, h * 0.68);
                    g.lineTo(w * 0.7, h * 0.78);
                    g.stroke();
                } else if (label === 'meta') {
                    g.strokeStyle = '#62a9ff';
                    g.lineWidth = 8;
                    g.beginPath();
                    g.ellipse(w * 0.23, h * 0.47, 22, 34, -0.25, 0, Math.PI * 2);
                    g.stroke();
                }  else if (label === 'nvidia') {
                    g.fillStyle = '#8bd34b';
                    g.fillRect(w * 0.16, h * 0.34, 18, 72);
                } else if (label === 'uber') {
                    // clean black-on-white wordmark, tight letter spacing
                    g.fillStyle = '#101923';
                    g.fillRect(0, 0, w, h);
                    g.fillStyle = '#f7f7f5';
                    g.font = '700 150px Arial, sans-serif';
                    g.fillText('Uber', w / 2, h * 0.5, w * 0.8);
                } else if (label === 'tesla') {
                    // stylized "T" shield mark above the wordmark
                    g.fillStyle = '#e82127';
                    const tx = w / 2, ty = h * 0.4, s = 70;
                    g.beginPath();
                    g.moveTo(tx - s, ty - s * 0.5);
                    g.lineTo(tx + s, ty - s * 0.5);
                    g.lineTo(tx + s * 0.35, ty - s * 0.5);
                    g.lineTo(tx + s * 0.35, ty + s * 0.9);
                    g.lineTo(tx - s * 0.35, ty + s * 0.9);
                    g.lineTo(tx - s * 0.35, ty - s * 0.5);
                    g.closePath();
                    g.fill();
                } else if (label === 'zomato') {
                    g.fillStyle = '#1c1c1c';
                    g.fillRect(0, 0, w, h);
                    g.fillStyle = '#e23744';
                    g.font = '800 140px Arial, sans-serif';
                    g.fillText('zomato', w / 2, h * 0.5, w * 0.85);
                } else if (label === 'swiggy') {
                    g.fillStyle = '#1c1c1c';
                    g.fillRect(0, 0, w, h);
                    g.fillStyle = '#fc8019';
                    g.font = '800 140px Arial, sans-serif';
                    g.fillText('Swiggy', w / 2, h * 0.5, w * 0.85);
                }
                else if (label === 'apple') {
                    const ax = w / 2, ay = h * 0.52, s = 90;
                    g.fillStyle = '#f0f0ed';
                    g.beginPath();
                    g.moveTo(ax, ay - s * 0.62);
                    g.bezierCurveTo(ax + s * 0.5, ay - s * 0.9, ax + s * 0.95, ay - s * 0.55, ax + s * 0.95, ay);
                    g.bezierCurveTo(ax + s * 0.95, ay + s * 0.75, ax + s * 0.55, ay + s * 1.1, ax + s * 0.25, ay + s * 1.1);
                    g.bezierCurveTo(ax + s * 0.05, ay + s * 1.1, ax - s * 0.05, ay + s * 1.1, ax - s * 0.25, ay + s * 1.1);
                    g.bezierCurveTo(ax - s * 0.55, ay + s * 1.1, ax - s * 0.95, ay + s * 0.75, ax - s * 0.95, ay);
                    g.bezierCurveTo(ax - s * 0.95, ay - s * 0.55, ax - s * 0.5, ay - s * 0.9, ax, ay - s * 0.62);
                    g.closePath();
                    g.fill();
                    // bite
                    g.save();
                    g.globalCompositeOperation = 'destination-out';
                    g.beginPath();
                    g.arc(ax + s * 0.8, ay - s * 0.05, s * 0.28, 0, Math.PI * 2);
                    g.fill();
                    g.restore();
                    // leaf
                    g.fillStyle = '#f0f0ed';
                    g.beginPath();
                    g.ellipse(ax + s * 0.1, ay - s * 0.9, s * 0.18, s * 0.09, -0.6, 0, Math.PI * 2);
                    g.fill();
                }
            }
        }, 768, 256);
    }

    function skyTexture(theme) {
        return makeCanvasTexture((g, w, h) => {
            const grad = g.createLinearGradient(0, 0, 0, h);
            grad.addColorStop(0, theme.skyTop);
            grad.addColorStop(0.56, theme.skyMid);
            grad.addColorStop(1, theme.horizon);
            g.fillStyle = grad;
            g.fillRect(0, 0, w, h);

            const sx = w * (theme.solarX || 0.78);
            const sy = h * (theme.solarY || 0.42);

            if (theme.stars) {
                // Faint halo still suits the moon, since the moon has no
                // separate sprite of its own.
                const halo = g.createRadialGradient(sx, sy, 5, sx, sy, 150);
                halo.addColorStop(0, 'rgba(170,198,255,0.2)');
                halo.addColorStop(1, 'rgba(255,231,190,0)');
                g.fillStyle = halo;
                g.fillRect(0, 0, w, h);

                for (let i = 0; i < 145; i++) {
                    const x = (Math.sin(i * 91.7) * 0.5 + 0.5) * w;
                    const y = (Math.sin(i * 37.1 + 2) * 0.5 + 0.5) * h * 0.72;
                    const r = i % 11 === 0 ? 2.1 : 0.9;
                    g.fillStyle = `rgba(235,241,255,${0.3 + (i % 5) * 0.1})`;
                    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
                }
                // A crescent moon, kept high enough to remain clear of the skyline.
                g.fillStyle = 'rgba(232,239,255,0.92)';
                g.beginPath(); g.arc(sx, sy, 27, 0, Math.PI * 2); g.fill();
                g.fillStyle = theme.skyTop;
                g.beginPath(); g.arc(sx + 11, sy - 8, 24, 0, Math.PI * 2); g.fill();
            }
            // The actual sun (disc + glow) is no longer baked into this
            // texture at all — sunSprite is the single source of the sun's
            // body and position now, so the two can never show up twice or
            // drift apart when solarX/solarY/solarRadius are tuned.

            // Thin high cloud streaks keep the sky from looking like a flat gradient.
            if (!theme.stars) {
                for (let i = 0; i < 5; i++) {
                    const y = h * (0.18 + i * 0.075);
                    const x = w * (0.08 + (i % 2) * 0.36);
                    g.strokeStyle = `rgba(255,255,255,${theme.name === 'Afternoon' ? 0.12 : 0.09})`;
                    g.lineWidth = 9;
                    g.beginPath();
                    g.moveTo(x, y);
                    g.bezierCurveTo(x + 70, y - 13, x + 165, y + 9, x + 250, y - 2);
                    g.stroke();
                }
            }
        }, 1024, 512);
    }

    function sunGlowTexture() {
        return makeCanvasTexture((g, w, h) => {
            const cx = w / 2, cy = h / 2;

            // Soft atmospheric glow.
            const outer = g.createRadialGradient(cx, cy, 0, cx, cy, w / 2);
            outer.addColorStop(0, 'rgba(255,255,255,0.55)');
            outer.addColorStop(0.28, 'rgba(255,255,255,0.32)');
            outer.addColorStop(0.55, 'rgba(255,255,255,0.12)');
            outer.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = outer;
            g.fillRect(0, 0, w, h);

            // Sharp, bright disc at the centre — this is what reads as an
            // actual sun instead of a diffuse glow with no real body.
            const discRadius = w * 0.16;
            const disc = g.createRadialGradient(cx, cy, 0, cx, cy, discRadius);
            disc.addColorStop(0, 'rgba(255,255,255,1)');
            disc.addColorStop(0.55, 'rgba(255,250,235,0.98)');
            disc.addColorStop(0.85, 'rgba(255,238,205,0.85)');
            disc.addColorStop(1, 'rgba(255,238,205,0)');
            g.fillStyle = disc;
            g.fillRect(0, 0, w, h);
        }, 256, 256);
    }

    function cardboardTexture() {
        return makeCanvasTexture((g, w, h) => {
            const base = g.createLinearGradient(0, 0, w, h);
            base.addColorStop(0, '#c9a877');
            base.addColorStop(0.5, '#b5926059');
            base.addColorStop(0.5, '#b89468');
            base.addColorStop(1, '#a87f54');
            g.fillStyle = base;
            g.fillRect(0, 0, w, h);

            // Corrugation: fine repeating ridges, the single biggest cue that
            // reads as "cardboard" rather than flat painted brown.
            g.strokeStyle = 'rgba(90,62,34,0.16)';
            g.lineWidth = 2;
            for (let x = -h; x < w + h; x += 9) {
                g.beginPath();
                g.moveTo(x, 0);
                g.lineTo(x + h, h);
                g.stroke();
            }
            g.strokeStyle = 'rgba(255,240,210,0.10)';
            for (let x = -h + 4; x < w + h; x += 9) {
                g.beginPath();
                g.moveTo(x, 0);
                g.lineTo(x + h, h);
                g.stroke();
            }

            // Fiber speckle + a few worn/scuffed patches.
            for (let i = 0; i < 3000; i++) {
                const x = Math.random() * w, y = Math.random() * h;
                g.fillStyle = Math.random() > 0.5 ? 'rgba(70,48,28,0.08)' : 'rgba(235,210,170,0.07)';
                g.fillRect(x, y, 1.5, 1.5);
            }
            for (let i = 0; i < 6; i++) {
                const x = Math.random() * w, y = Math.random() * h;
                g.fillStyle = 'rgba(60,40,24,0.09)';
                g.beginPath();
                g.ellipse(x, y, 30 + Math.random() * 60, 18 + Math.random() * 30, Math.random() * Math.PI, 0, Math.PI * 2);
                g.fill();
            }
        }, 512, 512);
    }

    function concreteTexture() {
        return makeCanvasTexture((g, w, h) => {
            g.fillStyle = '#4a4e53';
            g.fillRect(0, 0, w, h);
            for (let i = 0; i < 5200; i++) {
                const x = Math.random() * w;
                const y = Math.random() * h;
                const a = Math.random() * 0.13;
                const size = Math.random() * 2.1 + 0.35;
                g.fillStyle = Math.random() > 0.52
                    ? `rgba(225,229,232,${a})`
                    : `rgba(8,13,18,${a + 0.025})`;
                g.fillRect(x, y, size, size * 0.7);
            }
            // Fine aggregate and a few faint repair seams, not a glossy mirror.
            g.strokeStyle = 'rgba(20,25,30,0.2)';
            g.lineWidth = 2;
            for (let y = 92; y < h; y += 150) {
                g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 3); g.stroke();
            }
        }, 1024, 512);
    }

    function asphaltTexture() {
        return makeCanvasTexture((g, w, h) => {

            // Real asphalt isn't a flat neutral gray — it leans warm/brown
            // where aggregate shows through and cool/blue in shadowed wear
            // areas. A soft diagonal two-tone base instead of one flat fill
            // is what stops it from reading as a solid color swatch.
            const base = g.createLinearGradient(0, 0, w * 0.6, h);
            base.addColorStop(0, '#3a3a3c');
            base.addColorStop(0.45, '#413f3d');
            base.addColorStop(1, '#363738');
            g.fillStyle = base;
            g.fillRect(0, 0, w, h);

            // Loose patchwork of subtly warmer/cooler zones — old vs. newer
            // repaving, as on an actual street.
            for (let i = 0; i < 10; i++) {
                const x = Math.random() * w;
                const y = Math.random() * h;
                const warm = Math.random() > 0.5;
                g.fillStyle = warm
                    ? 'rgba(74,66,56,0.07)'
                    : 'rgba(52,58,64,0.07)';
                g.beginPath();
                g.ellipse(x, y, 80 + Math.random() * 140, 40 + Math.random() * 70,
                    Math.random() * Math.PI, 0, Math.PI * 2);
                g.fill();
            }

            // Fine, irregular asphalt grain.
            for (let i = 0; i < 28000; i++) {
                const x = Math.random() * w;
                const y = Math.random() * h;
                const size = 0.5 + Math.random() * 2;

                const alpha = 0.025 + Math.random() * 0.10;

                g.fillStyle = Math.random() > 0.5
                    ? `rgba(220,225,225,${alpha})`
                    : `rgba(5,9,12,${alpha})`;

                g.fillRect(x, y, size, size);
            }

            // Irregular worn patches, not horizontal stripes.
            for (let i = 0; i < 45; i++) {
                const x = Math.random() * w;
                const y = Math.random() * h;

                g.fillStyle = i % 2
                    ? 'rgba(5,9,12,0.12)'
                    : 'rgba(190,195,195,0.055)';

                g.beginPath();
                g.ellipse(
                    x, y,
                    8 + Math.random() * 35,
                    5 + Math.random() * 18,
                    Math.random() * Math.PI,
                    0, Math.PI * 2
                );
                g.fill();
            }

            // Natural cracks.
            for (let i = 0; i < 22; i++) {
                let x = Math.random() * w;
                let y = Math.random() * h;

                g.strokeStyle = 'rgba(5,9,12,0.48)';
                g.lineWidth = 1 + Math.random() * 1.2;

                g.beginPath();
                g.moveTo(x, y);

                for (let j = 0; j < 7; j++) {
                    x += (Math.random() - 0.4) * 24;
                    y += (Math.random() - 0.5) * 20;
                    g.lineTo(x, y);
                }

                g.stroke();
            }

            // that catch light differently from the dry asphalt around them.
            for (let i = 0; i < 6; i++) {
                const x = Math.random() * w;
                const y = Math.random() * h;
                const sheen = g.createRadialGradient(x, y, 0, x, y, 30 + Math.random() * 50);
                sheen.addColorStop(0, 'rgba(180,195,205,0.09)');
                sheen.addColorStop(0.6, 'rgba(160,175,185,0.04)');
                sheen.addColorStop(1, 'rgba(160,175,185,0)');
                g.fillStyle = sheen;
                g.beginPath();
                g.ellipse(x, y, 40 + Math.random() * 60, 14 + Math.random() * 20,
                    Math.random() * Math.PI, 0, Math.PI * 2);
                g.fill();
            }

        }, 1024, 512);
    }
    function asphaltRoughnessTexture() {
        // Grayscale companion to asphaltTexture: white = rough/dry asphalt,
        // dark = smoother/wetter patches. Without this, roughness is a flat
        // scalar and the road can never show the dull-vs-sheen contrast real
        // asphalt has — it only ever looks like one uniform matte color.
        return makeCanvasTexture((g, w, h) => {
            g.fillStyle = '#e6e6e6';
            g.fillRect(0, 0, w, h);

            for (let i = 0; i < 9000; i++) {
                const x = Math.random() * w;
                const y = Math.random() * h;
                const v = 210 + Math.random() * 40;
                g.fillStyle = `rgba(${v},${v},${v},0.12)`;
                g.fillRect(x, y, 1.4, 1.4);
            }

            for (let i = 0; i < 6; i++) {
                const x = Math.random() * w;
                const y = Math.random() * h;
                const sheen = g.createRadialGradient(x, y, 0, x, y, 30 + Math.random() * 50);
                sheen.addColorStop(0, 'rgba(60,60,60,0.5)');
                sheen.addColorStop(0.6, 'rgba(90,90,90,0.25)');
                sheen.addColorStop(1, 'rgba(90,90,90,0)');
                g.fillStyle = sheen;
                g.beginPath();
                g.ellipse(x, y, 40 + Math.random() * 60, 14 + Math.random() * 20,
                    Math.random() * Math.PI, 0, Math.PI * 2);
                g.fill();
            }
        }, 1024, 512);
    }

    function sidewalkTexture() {
        return makeCanvasTexture((g, w, h) => {
            g.fillStyle = '#b8bbb7';
            g.fillRect(0, 0, w, h);

            const cols = 8;
            const rows = 3;
            const cw = w / cols;
            const rh = h / rows;
            for (let row = 0; row < rows; row++) {
                for (let col = 0; col < cols; col++) {
                    const seed = Math.abs(Math.sin((col + 2) * 18.31 + (row + 1) * 7.17));
                    const x = col * cw + 4;
                    const y = row * rh + 4;
                    const tileW = cw - 8;
                    const tileH = rh - 8;
                    const tone = Math.round(174 + seed * 28);
                    g.fillStyle = `rgb(${tone},${tone + 2},${tone})`;
                    g.fillRect(x, y, tileW, tileH);

                    // Bevel-like top edge and a darker lower edge make each slab readable.
                    g.fillStyle = 'rgba(255,255,255,0.16)';
                    g.fillRect(x + 2, y + 2, tileW - 4, 2);
                    g.fillRect(x + 2, y + 2, 2, tileH - 4);
                    g.fillStyle = 'rgba(20,25,27,0.20)';
                    g.fillRect(x + 2, y + tileH - 4, tileW - 4, 2);
                    g.fillRect(x + tileW - 4, y + 2, 2, tileH - 4);

                    // Tiny mineral flecks stop the pavers from reading as plastic.
                    for (let k = 0; k < 18; k++) {
                        const fx = x + 5 + Math.random() * (tileW - 10);
                        const fy = y + 5 + Math.random() * (tileH - 10);
                        g.fillStyle = k % 2
                            ? 'rgba(245,245,238,0.11)'
                            : 'rgba(26,31,32,0.09)';
                        g.fillRect(fx, fy, 1.3, 1.3);
                    }
                }
            }

            // Recessed joints between paving rows and columns.
            g.strokeStyle = 'rgba(28,33,35,0.62)';
            g.lineWidth = 5;
            for (let col = 0; col <= cols; col++) {
                g.beginPath();
                g.moveTo(col * cw, 0);
                g.lineTo(col * cw, h);
                g.stroke();
            }
            for (let row = 0; row <= rows; row++) {
                g.beginPath();
                g.moveTo(0, row * rh);
                g.lineTo(w, row * rh);
                g.stroke();
            }
        }, 1024, 384);
    }

    function concreteFacadeTexture(seed = 0) {
        return makeCanvasTexture((g, w, h) => {
            const phase = seed * 29.7;
            const grad = g.createLinearGradient(0, 0, w, h);
            grad.addColorStop(0, '#aeb7bd');
            grad.addColorStop(0.5, '#858f98');
            grad.addColorStop(1, '#727f89');
            g.fillStyle = grad;
            g.fillRect(0, 0, w, h);

            const cols = 12, rows = 8;
            const cw = w / cols, rh = h / rows;
            for (let row = 0; row < rows; row++) {
                for (let col = 0; col < cols; col++) {
                    const windowSeed = Math.abs(Math.sin((col + 3) * 14.7 + (row + 1) * 6.31 + phase));
                    const seed2 = Math.abs(Math.sin((col + 7) * 5.23 + (row + 2) * 11.9 + phase));
                    // Tiny per-window jitter on the inset — a perfectly even
                    // punched-window grid is the clearest "rendered" tell on
                    // a concrete facade; real precast panels vary by a few
                    // centimetres window to window.
                    const inset = 4 + seed2 * 3.5;
                    g.fillStyle = windowSeed > 0.73
                        ? 'rgba(255,213,163,0.62)'
                        : `rgba(21,39,54,${0.62 + windowSeed * 0.2})`;
                    g.fillRect(col * cw + inset, row * rh + inset, cw - inset * 2, rh * 0.62);
                    g.fillStyle = 'rgba(228,235,239,0.72)';
                    g.fillRect(col * cw + inset, row * rh + rh * 0.68, cw - inset * 2, 3);
                }
            }
            // Faint vertical rain-staining below a handful of sills — concrete
            // facades weather unevenly, and a flat clean panel reads as fake.
            for (let col = 0; col < cols; col++) {
                const streakSeed = Math.abs(Math.sin((col + 1) * 22.4 + phase));
                if (streakSeed < 0.6) continue;
                const x = col * cw + cw * 0.3;
                g.fillStyle = `rgba(15,22,27,${0.05 + streakSeed * 0.07})`;
                g.fillRect(x, h * (0.08 + streakSeed * 0.3), cw * 0.42, h * (0.55 - streakSeed * 0.2));
            }
            g.strokeStyle = 'rgba(32,45,56,0.3)';
            g.lineWidth = 4;
            for (let col = 0; col <= cols; col++) {
                g.beginPath(); g.moveTo(col * cw, 0); g.lineTo(col * cw, h); g.stroke();
            }
            g.strokeStyle = 'rgba(242,245,246,0.14)';
            g.lineWidth = 3;
            for (let row = 0; row <= rows; row++) {
                g.beginPath(); g.moveTo(0, row * rh); g.lineTo(w, row * rh); g.stroke();
            }
        }, 1024, 512);
    }

    function roundedRectPath(g, x, y, w, h, r) {
        g.beginPath();
        g.moveTo(x + r, y);
        g.arcTo(x + w, y, x + w, y + h, r);
        g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r);
        g.arcTo(x, y, x + w, y, r);
        g.closePath();
    }

    function shadeColor(hex, percent) {
        const c = hex.replace('#', '');
        const num = parseInt(c.length === 3 ? c.split('').map(ch => ch + ch).join('') : c, 16);
        const clamp = v => Math.max(0, Math.min(255, v));
        const r = clamp((num >> 16) + Math.round(2.55 * percent));
        const gr = clamp(((num >> 8) & 0xff) + Math.round(2.55 * percent));
        const b = clamp((num & 0xff) + Math.round(2.55 * percent));
        return `rgb(${r},${gr},${b})`;
    }

    function labelTexture(label, bg = '#1c2b36', fg = '#ffffff') {
        return makeCanvasTexture((g, w, h) => {
            const text = String(label || 'RESUME').trim().toUpperCase();

            g.fillStyle = bg;
            g.fillRect(0, 0, w, h);

            g.strokeStyle = 'rgba(255,255,255,0.45)';
            g.lineWidth = 5;
            g.strokeRect(18, 18, w - 36, h - 36);

            // Normal (not bold) weight — plain, ordinary text.
            const fontWeight = 400;
            const maxTextWidth = w - 50;
            const maxTextHeight = h - 50;

            // Start big and shrink only as far as needed to fit the box,
            // so short labels stay large and long ones still fit — but the
            // font is never fixed at one size regardless of content.
            let fontSize = 300;
            let lines = [];
            while (fontSize > 60) {
                g.font = `${fontWeight} ${fontSize}px Arial, sans-serif`;
                const words = text.split(/\s+/).filter(Boolean);
                lines = [];
                let current = '';
                for (const word of words) {
                    const candidate = current ? `${current} ${word}` : word;
                    if (current && g.measureText(candidate).width > maxTextWidth) {
                        lines.push(current);
                        current = word;
                    } else {
                        current = candidate;
                    }
                }
                if (current) lines.push(current);

                const lineHeight = fontSize * 1.15;
                const widthOk = lines.every(line => g.measureText(line).width <= maxTextWidth);
                const heightOk = lineHeight * lines.length <= maxTextHeight;
                if (widthOk && heightOk) break;
                fontSize -= 8;
            }

            const lineHeight = fontSize * 1.15;
            const totalHeight = lineHeight * lines.length;
            const firstY = h / 2 - totalHeight / 2 + lineHeight / 2;

            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = fg;
            lines.forEach((line, index) => {
                g.fillText(line, w / 2, firstY + index * lineHeight, maxTextWidth);
            });
        }, 1024, 512);
    }

    function doorPanelTexture(label, final = false) {
        return makeCanvasTexture((g, w, h) => {
            const gradient = g.createLinearGradient(0, 0, w, h);
            gradient.addColorStop(0, final ? '#65502f' : '#385b70');
            gradient.addColorStop(0.48, final ? '#263f50' : '#244356');
            gradient.addColorStop(1, '#142a3b');
            g.fillStyle = gradient;
            g.fillRect(0, 0, w, h);

            // Subtle glass reflections keep it reading as a door, not a floating banner.
            const reflection = g.createLinearGradient(0, 0, w * 0.35, 0);
            reflection.addColorStop(0, 'rgba(255,255,255,0.17)');
            reflection.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = reflection;
            g.fillRect(0, 0, w * 0.35, h);

            const margin = 20, radius = 22;
            roundedRectPath(g, margin, margin, w - margin * 2, h - margin * 2, radius);
            g.lineWidth = 6;
            g.strokeStyle = final ? 'rgba(255,219,153,0.85)' : 'rgba(223,241,249,0.8)';
            g.stroke();
            roundedRectPath(g, margin + 14, margin + 14, w - (margin + 14) * 2, h - (margin + 14) * 2, radius * 0.7);
            g.lineWidth = 2;
            g.strokeStyle = 'rgba(255,255,255,0.14)';
            g.stroke();

            const text = String(label || 'OFFER').toUpperCase();
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            let fontSize = text.length > 9 ? 78 : text.length > 6 ? 92 : 112;
            g.font = `800 ${fontSize}px 'Helvetica Neue', Arial, sans-serif`;
            while (g.measureText(text).width > w - 86 && fontSize > 46) {
                fontSize -= 4;
                g.font = `800 ${fontSize}px 'Helvetica Neue', Arial, sans-serif`;
            }
            g.shadowColor = 'rgba(0,0,0,0.4)';
            g.shadowBlur = 8;
            g.shadowOffsetY = 3;
            g.fillStyle = final ? '#ffe4a8' : '#f4f7f7';
            g.fillText(text, w / 2, h * 0.51);
            g.shadowBlur = 0;
            g.shadowOffsetY = 0;

            g.fillStyle = final ? 'rgba(255,224,164,0.9)' : 'rgba(221,239,247,0.78)';
            g.fillRect(w * 0.28, h * 0.67, w * 0.44, 5);
        }, 512, 900);
    }

    function mesh(geometry, material, parent, position) {
        const object = new THREE.Mesh(geometry, material);
        if (position) object.position.set(position.x || 0, position.y || 0, position.z || 0);
        object.castShadow = true;
        object.receiveShadow = true;
        parent.add(object);
        return object;
    }

    function addBox(parent, width, height, depth, material, x, y, z) {
        return mesh(new THREE.BoxGeometry(width, height, depth), material, parent, { x, y, z });
    }

    function disposeTree(object) {
        object.traverse(child => {
            if (child.geometry) child.geometry.dispose();
            if (child.material) {
                const materials = Array.isArray(child.material) ? child.material : [child.material];
                materials.forEach(material => {
                    for (const value of Object.values(material)) {
                        if (value && value.isTexture) value.dispose();
                    }
                    material.dispose();
                });
            }
        });
    }

    function clearGroup(group) {
        while (group.children.length) {
            const child = group.children[group.children.length - 1];
            group.remove(child);
            disposeTree(child);
        }
    }

    function addTree(parent, x, baseY, z, s = 1) {
        const trunk = mat('#554339', 0.94);
        const leaves = [mat('#263e35', 0.92), mat('#365244', 0.9), mat('#536b50', 0.92)];
        const group = new THREE.Group();
        group.position.set(x, baseY, z);
        parent.add(group);
        mesh(new THREE.CylinderGeometry(0.11 * s, 0.18 * s, 2.1 * s, 7), trunk, group, { x: 0, y: 1.05 * s, z: 0 });
        const clusters = [
            [-0.45, 2.55, 0.0, 0.92], [0.38, 2.7, 0.08, 1.05],
            [0, 3.35, -0.08, 1.1], [-0.12, 2.2, 0.18, 0.8]
        ];
        clusters.forEach((p, i) => {
            const foliage = mesh(new THREE.IcosahedronGeometry(p[3] * s, 2), leaves[i % leaves.length], group,
                { x: p[0] * s, y: p[1] * s, z: p[2] });
            foliage.scale.set(1.05, 0.9, 0.82);
            foliage.castShadow = false;
        });
        return group;
    }

    function addBrandSign(parent, name, x, y, z, width = 2.25) {
        const sign = new THREE.Group();
        sign.position.set(x, y, z);
        parent.add(sign);
        const panel = mat('#111b26', 0.38, 0.2);
        addBox(sign, width + 0.18, 0.78, 0.14, panel, 0, 0, 0);
        const texture = brandTexture(name);
        const face = mesh(new THREE.PlaneGeometry(width, 0.62),
            new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
            sign, { x: 0, y: 0, z: 0.079 });
        face.renderOrder = 3;
        return sign;
    }

    function addOfficeBuilding(parent, x, baseY, width, height, z, options = {}) {
        const group = new THREE.Group();
        group.position.set(x, baseY, z);
        parent.add(group);

        const style = options.style || 'glass';
        const depth = options.depth || 1.35;
        const baseColor = options.tint || '#aab4bd';
        // Derive a per-building seed from its own position and size so two
        // buildings never draw the exact same window pattern.
        const facadeSeed = Math.abs(Math.sin(x * 0.913 + width * 3.31 + height * 5.07));
        const facadeTexture = style === 'concrete' ? concreteFacadeTexture(facadeSeed) : glassTexture(facadeSeed);
        const bodyMat = new THREE.MeshStandardMaterial({
            map: facadeTexture,
            color: baseColor,
            // Glossier, slightly less metallic glass reads as glazing catching
            // direct light rather than a painted-on reflective sticker.
            roughness: style === 'glass' ? 0.24 : 0.88,
            metalness: style === 'glass' ? 0.22 : 0.035
        });
        buildingMaterials.push(bodyMat);
        addBox(group, width, height, depth, bodyMat, 0, height / 2, 0);

        const frontZ = depth / 2 + 0.035;
        const frameMat = mat(style === 'concrete' ? '#9ca5aa' : '#263541', 0.52, 0.34);
        const edgeMat = mat(style === 'concrete' ? '#737f87' : '#1c2a35', 0.5, 0.22);
        addBox(group, 0.12, height + 0.12, depth + 0.1, edgeMat, -width / 2, height / 2, 0.02);
        addBox(group, 0.12, height + 0.12, depth + 0.1, edgeMat, width / 2, height / 2, 0.02);
        addBox(group, width + 0.14, 0.12, depth + 0.12, frameMat, 0, height, 0.03);

        // Thin floor bands and mullions give the facade a believable scale.
        const floors = Math.max(4, Math.floor(height / 0.78));
        for (let i = 1; i < floors; i++) {
            const y = (height / floors) * i;
            addBox(group, width + 0.04, 0.035, depth + 0.08,
                frameMat, 0, y, 0.045);
        }
        const columns = Math.max(3, Math.floor(width / 0.82));
        for (let i = 1; i < columns; i++) {
            const cx = -width / 2 + (width / columns) * i;
            addBox(group, 0.035, height - 0.14, 0.055,
                edgeMat, cx, height / 2, frontZ);
        }

        // A darker, recessed ground-floor lobby separates the facade from the street.
        const lobbyMat = new THREE.MeshStandardMaterial({
            color: '#344957', roughness: 0.28, metalness: 0.25,
            emissive: '#1a2c38', emissiveIntensity: 0.12
        });
        windowMaterials.push(lobbyMat);
        addBox(group, width * 0.56, Math.min(0.92, height * 0.23), 0.07,
            lobbyMat, 0, 0.49, frontZ + 0.06);

        // Narrow vertical fins catch the sunlight without turning each building into a wall.
        if (style === 'glass') {
            for (let i = 0; i < 3; i++) {
                const fx = -width * 0.34 + i * width * 0.34;
                addBox(group, 0.045, height - 0.2, 0.09,
                    frameMat, fx, height / 2, frontZ + 0.055);
            }
        }

        if (options.brand) {
            const signWidth = Math.min(width * 0.76, options.brand.length > 6 ? 2.55 : 2.25);
            addBrandSign(group, options.brand,
                -width * 0.08,
                Math.min(height - 0.78, height * 0.58),
                frontZ + 0.11,
                signWidth);
        }

        // Small rooftop parapet and mechanical housings add a recognisable
        // skyline edge. Sizes are hashed from this building's own width/height
        // instead of fixed — identical rooftop boxes repeated down an entire
        // skyline is one of the more obvious "copy-pasted asset" tells.
        addBox(group, width + 0.2, 0.11, depth + 0.16,
            frameMat, 0, height + 0.055, 0.02);
        const roofSeed = Math.abs(Math.sin(width * 9.1 + height * 5.7));
        const unitCount = roofSeed > 0.5 ? 2 : 1;
        for (let i = 0; i < unitCount; i++) {
            const seed = Math.abs(Math.sin(width * 3.3 + height * 7.1 + i * 13.4));
            const unitW = 0.3 + seed * 0.3;
            const unitH = 0.15 + seed * 0.18;
            addBox(group, unitW, unitH, unitW + 0.02, mat('#68747d', 0.82, 0.06),
                -width * 0.23 + i * width * 0.46, height + 0.055 + unitH / 2, -0.05);
        }

        // Distant architecture should shape the skyline, not cast hard shadows over gameplay.
        group.traverse(child => {
            if (child.isMesh) {
                child.castShadow = false;
                child.receiveShadow = false;
            }
        });
        return group;
    }

    function addSceneryTrack(object, baseX, span, speed) {
        sceneryTracks.push({ object, baseX, span, speed });
    }

    function buildEnvironment(s) {
        clearGroup(environment);
        clearGroup(worldItems);
        obstacleMeshes.clear();
        coinMeshes.clear();
        powerMeshes.clear();
        doorMeshes.clear();
        groundMarkers = [];
        sceneryTracks = [];
        buildingMaterials = [];
        windowMaterials = [];
        lampMaterials = [];
        activeThemeIndex = -1;
        skyMesh = null;
        skyMaterial = null;
        roadMaterial = null;
        curbMaterial = null;
        roadSheenMaterial = null;
        sidewalkMaterial = null;
        sunCurOpacity = sunTargetOpacity = 0;

        const scale = 10 / s.LH;
        const worldWidth = s.LW * scale;
        const groundY = (s.LH / 2 - s.GY) * scale;
        layout = { scale, worldWidth, groundY, LW: s.LW, LH: s.LH, GY: s.GY };

        camera.left = -worldWidth / 2;
        // Give the sky extra room at the top (for the sun) without trimming
        // nearly as much off the bottom — trimming the bottom too aggressively
        // was clipping the thin road-lane dashes out of the visible window.
        const SKY_HEADROOM = 1.6;   // extra space added above
        const GROUND_TRIM = 0;    // how much of the old bottom gap we remove
        camera.right = worldWidth / 2;
        camera.top = 5 + SKY_HEADROOM;
        camera.bottom = -5 + GROUND_TRIM;
        camera.updateProjectionMatrix();

        // Dimmer, less saturated ambient than before — a bright hemisphere
        // light was flattening the whole scene and burying the runner.
        // Pulled down a little further: real outdoor ambient fill rarely
        // competes with direct sun, and the flatter the ambient, the more
        // the key light's shadows carry the sense of real depth.
        ambientLight = new THREE.HemisphereLight(0xdbe3e9, 0x44434a, 1.05);
        environment.add(ambientLight);
        keyLight = new THREE.DirectionalLight(0xffeedb, 1.85);
        keyLight.position.set(-9, 12, 13);
        keyLight.castShadow = true;
        // Higher-resolution, tightly fitted shadow frustum plus a normal
        // bias (instead of relying on depth bias alone) — this removes the
        // jagged, stair-stepped shadow edges that read as "rendered" rather
        // than photographed.
        keyLight.shadow.mapSize.set(2048, 2048);
        keyLight.shadow.camera.left = -20;
        keyLight.shadow.camera.right = 20;
        keyLight.shadow.camera.top = 13;
        keyLight.shadow.camera.bottom = -13;
        keyLight.shadow.camera.near = 1;
        keyLight.shadow.camera.far = 42;
        keyLight.shadow.bias = -0.00012;
        keyLight.shadow.normalBias = 0.028;
        keyLight.shadow.radius = 2.4;
        environment.add(keyLight);

        // Low cool fill from the camera side only — keeps the runner's
        // shadow side from disappearing into dark backgrounds at night
        // without brightening the scene itself.
        fillLight = new THREE.DirectionalLight(0xaecbe8, 0.4);
        fillLight.position.set(6, 5, 20);
        environment.add(fillLight);

        // The sky remains open above a low, broken skyline.
        skyMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', depthWrite: false, fog: false });
        skyMesh = mesh(new THREE.PlaneGeometry(worldWidth * 5, 25), skyMaterial,
            environment, { x: 0, y: 1.25, z: -30 });
        skyMesh.renderOrder = -5;
        skyMesh.castShadow = false;
        skyMesh.receiveShadow = false;

        sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
            map: sunGlowTexture(), color: '#fff2cf', transparent: true,
            blending: THREE.AdditiveBlending, depthWrite: false, fog: false
        }));
        sunSprite.renderOrder = -3;
        sunSprite.position.set(0, 0, SUN_Z);
        environment.add(sunSprite);
        lastSunTime = clock.getElapsedTime();

        const span = worldWidth * 2.9;

        // Distant, shorter towers. They are widely spaced so the sky stays visible.
        // Widths/heights/depth and the per-tower x position all come from a
        // sine-hash per index rather than a short modulo cycle — the old
        // (i*7)%4 / (i*5+2)%5 pattern repeats every 20 buildings, which at
        // only 17 of them produced an obviously tiled, wallpaper-like
        // skyline. A real block never lines up like that.
        const farTints = ['#8997a1', '#a0a5aa', '#8997a8', '#9b9da4', '#7e909d', '#8793a3', '#959da6'];
        const farCount = 17;
        for (let i = 0; i < farCount; i++) {
            const seedW = Math.abs(Math.sin(i * 12.9898 + 4.14));
            const seedH = Math.abs(Math.sin(i * 7.233 + 1.71));
            const seedX = Math.abs(Math.sin(i * 3.71 + 9.21)) - 0.5;
            const seedZ = Math.abs(Math.sin(i * 5.07 + 6.63));
            const x = -span / 2 + (i + 0.5) * span / farCount + seedX * (span / farCount) * 0.5;
            const width = 1.85 + seedW * 1.7;
            const height = 2.1 + seedH * 2.35;
            const tower = addOfficeBuilding(
                environment, x, groundY + 0.04 - FAR_BUILDING_SINK, width, height,
                -25.5 - seedZ * 3.8,
                { style: seedH > 0.6 ? 'concrete' : 'glass', tint: farTints[i % farTints.length], depth: 0.85 }
            );
            addSceneryTrack(tower, x, span, 0.07);
        }

        // Mid-distance offices carry the company signs, spaced across the level.
        // Every round scrolls through this same campus rather than a static wallpaper.
        // Mid-distance offices carry the company signs, spaced across the level.
        // Every round scrolls through this same campus rather than a static wallpaper.
        const companies = [
            { brand: 'google', w: 3.7, h: 4.6, style: 'glass', tint: '#9eacb7' },
            { brand: 'amazon', w: 4.0, h: 4.0, style: 'concrete', tint: '#b6b1a8' },
            { brand: 'meta', w: 3.6, h: 4.8, style: 'glass', tint: '#9caeb8' },
            { brand: 'nvidia', w: 3.85, h: 4.25, style: 'glass', tint: '#9ba9b0' },
            { brand: 'openai', w: 4.0, h: 4.65, style: 'concrete', tint: '#b4b7b5' },
            { brand: 'netflix', w: 3.6, h: 3.9, style: 'glass', tint: '#a2a8b2' },
            { brand: 'apple', w: 3.5, h: 4.3, style: 'glass', tint: '#9daab5' },
            { brand: 'uber', w: 3.6, h: 4.1, style: 'glass', tint: '#9aa0a6' },
            { brand: 'tesla', w: 3.7, h: 4.35, style: 'concrete', tint: '#a8acae' },
            { brand: 'zomato', w: 3.5, h: 3.95, style: 'glass', tint: '#9eaab2' },
            { brand: 'swiggy', w: 3.6, h: 4.05, style: 'glass', tint: '#9ca8ae' }
        ];

        // Companies previously spaced across `span` (originally sized for 7
        // buildings). With more brands added, stretch a dedicated span for this
        // loop only, so per-building spacing stays identical to the original —
        // it must NOT touch `span` itself, since the far-building skyline loop
        // above still relies on that value.
        const ORIGINAL_COMPANY_COUNT = 7;
        const companySpan = span * (companies.length / ORIGINAL_COMPANY_COUNT);

        companies.forEach((building, i) => {
            const x = -companySpan / 2 + (i + 0.5) * companySpan / companies.length;
            const office = addOfficeBuilding(
                environment,
                x,
                groundY + 0.17,
                building.w,
                building.h,
                -4.5 - (i % 3) * 0.25,
                { ...building, depth: 1.25 }
            );
            addSceneryTrack(office, x, companySpan, 0.16);
        });

        // A handful of trees and planters provide scale, without turning the scene into a park.
        const treePositions = [-span * 0.42, -span * 0.08, span * 0.27, span * 0.47];

        treePositions.forEach((x, i) => {
            const treeGroup = addTree(
                environment,
                x,
                groundY + 0.28,
                -1.8,
                i % 2 ? 0.68 : 0.8
            );

            addSceneryTrack(treeGroup, x, span, 0.30);
        });

        const planterMat = mat('#737b78', 0.86, 0.04);
        const shrubMat = mat('#43584c', 0.96);
        for (const x of [-span * 0.31, -span * 0.04, span * 0.23, span * 0.46]) {
            const planter = new THREE.Group();
            planter.position.set(x, groundY, -3.25);
            environment.add(planter);
            addBox(planter, 1.35, 0.38, 0.72, planterMat, 0, 0.19, 0);
            for (let k = 0; k < 3; k++) {
                const shrub = mesh(new THREE.IcosahedronGeometry(0.28, 1), shrubMat,
                    planter, { x: -0.36 + k * 0.36, y: 0.58, z: 0.03 });
                shrub.scale.set(1.1, 0.72, 0.82);
            }
            addSceneryTrack(planter, x, span, 0.42);
        }

        // Street lamps are landmarks in the foreground, with restrained glow.
        for (const x of [-span * 0.43, -span * 0.16, span * 0.12, span * 0.39]) {
            const lampGroup = new THREE.Group();
            lampGroup.position.set(x, groundY + 0.17, -1);
            environment.add(lampGroup);
            const poleMat = mat('#35414a', 0.38, 0.58);
            addBox(lampGroup, 0.065, 3.15, 0.075, poleMat, 0, 1.575, 0);
            addBox(lampGroup, 0.48, 0.065, 0.1, poleMat, 0.2, 3.12, 0);
            const lampMat = new THREE.MeshStandardMaterial({
                color: '#fff0cf', emissive: '#ffd28d', emissiveIntensity: 0.12,
                roughness: 0.34
            });
            lampMaterials.push(lampMat);
            const lamp = mesh(new THREE.BoxGeometry(0.25, 0.1, 0.18), lampMat,
                lampGroup, { x: 0.4, y: 3.06, z: 0.03 });
            lamp.castShadow = false;
            addSceneryTrack(lampGroup, x, span, 0.42);
        }
        

        // -----------------------------------------------------------------
        // FOREGROUND STREET: layered road bed, raised tiled footpath, kerb,
        // drainage channel and lane paint.  The extra Z separation is what
        // makes the road read as a constructed 3D environment in side view.
        // -----------------------------------------------------------------
        const roadThickness = 1.35;
const bottomY = groundY - roadThickness;

const sidewalkHeight = 0.43;
const kerbHeight = 0.17;

// The road surface meets the player's feet.
const roadTop = groundY;
const roadHeight = roadTop - bottomY;
        const roadCenter = (roadTop + bottomY) / 2;
        const roadSpan = worldWidth * 3.4;

        const asphalt = asphaltTexture();
        asphalt.wrapS = THREE.RepeatWrapping;
        asphalt.wrapT = THREE.RepeatWrapping;
        asphalt.repeat.set(18, 2.1);

        const asphaltRough = asphaltRoughnessTexture();
        asphaltRough.wrapS = THREE.RepeatWrapping;
        asphaltRough.wrapT = THREE.RepeatWrapping;
        asphaltRough.repeat.copy(asphalt.repeat);

        roadMaterial = new THREE.MeshStandardMaterial({
            map: asphalt,
            roughnessMap: asphaltRough,
            // Reuse the same grayscale map as a cheap bump map — the puddle
            // sheen now reads as very slight real surface relief under the
            // key light, not just a painted-on color change.
            bumpMap: asphaltRough,
            bumpScale: 0.006,
            // A faint warm-gray tint instead of pure white keeps the road
            // from bleaching out under the key light and losing the texture's
            // own color variation.
            color: '#d8d3cb',
            roughness: 0.96,
            metalness: 0.01
        });
        const roadSurface = addBox(
    environment,
    roadSpan,
    roadHeight,
    ROAD_DEPTH,
    roadMaterial,
    0,
    roadCenter,
    ROAD_CENTER_Z
);
        roadSurface.castShadow = false;
        roadSurface.receiveShadow = true;

        // -------------------------------------------------------
// ROAD EDGE: shoulder, raised kerb, sidewalk and drainage
//
// The footpath belongs on the FAR side of the road — the side the
// buildings sit on (negative Z), not the near/camera side where the
// player runs. Everything below is measured from the road's far edge
// so the sidewalk lands in the gap between the road and the building
// line, the way a real street is laid out.
// -------------------------------------------------------

const roadFarEdgeZ = ROAD_CENTER_Z - ROAD_DEPTH / 2;

const kerbDepth = 0.22;
const kerbZ = roadFarEdgeZ - kerbDepth / 2;
const kerbY = groundY + kerbHeight / 2;

const sidewalkZ = roadFarEdgeZ - kerbDepth - 0.20;
const sidewalkTop = groundY + kerbHeight;

// Shoulder marking, slightly inside the road edge, on the building side.
const shoulderMat = mat('#41494e', 0.9, 0.02);

const shoulder = addBox(
    environment,
    roadSpan,
    0.008,
    0.08,
    shoulderMat,
    0,
    roadTop + 0.004,
    roadFarEdgeZ + 0.30
);

shoulder.castShadow = false;

// Textured raised sidewalk.
const pavers = sidewalkTexture();
pavers.wrapS = THREE.RepeatWrapping;
pavers.wrapT = THREE.RepeatWrapping;
pavers.repeat.set(5.5, 1.35);

sidewalkMaterial = new THREE.MeshStandardMaterial({
    map: pavers,
    color: '#d4d7d1',
    roughness: 0.96,
    metalness: 0.01
});

const sidewalk = addBox(
    environment,
    roadSpan,
    sidewalkHeight,
    0.72,
    sidewalkMaterial,
    0,
    sidewalkTop - sidewalkHeight / 2,
    sidewalkZ
);

sidewalk.castShadow = false;
sidewalk.receiveShadow = true;

// Thin highlight along the inner sidewalk edge (the edge facing the road,
// which is now the higher-Z face since the sidewalk sits on the far side).
const pathLip = addBox(
    environment,
    roadSpan,
    0.012,
    0.025,
    mat('#b9bfba', 0.82),
    0,
    sidewalkTop + 0.007,
    sidewalkZ + 0.34
);

pathLip.castShadow = false;

// Raised kerb directly between the road and sidewalk.
const kerbBacking = addBox(
    environment,
    roadSpan,
    kerbHeight,
    kerbDepth,
    mat('#555d61', 0.88, 0.02),
    0,
    kerbY,
    kerbZ
);

kerbBacking.castShadow = false;

curbMaterial = mat('#a9adb0', 0.82, 0.015);

const kerbCount = Math.ceil(roadSpan / 1.02);
const kerbSegmentWidth = roadSpan / kerbCount;

for (let i = 0; i < kerbCount; i++) {
    const x = -roadSpan / 2 + (i + 0.5) * kerbSegmentWidth;

    const segment = addBox(
        environment,
        kerbSegmentWidth - 0.035,
        kerbHeight - 0.035,
        kerbDepth - 0.025,
        curbMaterial,
        x,
        kerbY,
        kerbZ
    );

    segment.castShadow = false;
    segment.userData.baseX = x;
    groundMarkers.push(segment);
}



        // Fine joints across the footpath slabs, moving with the scrolling street.
        const tileLineMat = new THREE.MeshBasicMaterial({
            color: '#343b3e',
            transparent: true,
            opacity: 0.34,
            depthWrite: false
        });
        for (let i = 0; i < 48; i++) {
            const x = -roadSpan * 0.49 + i * roadSpan * 0.0208;
            const line = addBox(
    environment,
    0.014,
    0.018,
    0.56,
    tileLineMat,
    x,
    sidewalkTop + 0.012,
    sidewalkZ
);
            line.castShadow = false;
            line.userData.baseX = x;
            groundMarkers.push(line);
        }

        // Broken white lane paint — classic dashed road line, centered where
        // the player runs, with a believable dash:gap ratio and a faint
        // emissive kick so it stays readable even in the darker themes.
        const dashShadowMat = new THREE.MeshBasicMaterial({
            color: '#10151a', transparent: true, opacity: 0.45, depthWrite: false
        });
        const dashMat = new THREE.MeshStandardMaterial({
            color: '#c7cac5',
            roughness: 0.78,
            metalness: 0.02
        });
        const laneMarkingZ = ROAD_LANE_Z - 0.15;
        const dashLength = 0.9;
        const gapLength = 1.3;
        const unit = dashLength + gapLength;
        // Must match the wrap window in updateWorldMotion (layout.worldWidth * 3),
        // not roadSpan — tiling across a wider span than the wrap window causes
        // dashes to fold back onto each other's positions once scrolled.
        const markingSpan = layout.worldWidth * 3;
        const dashCount = Math.ceil(markingSpan / unit);
        for (let i = 0; i < dashCount; i++) {
        const x = -markingSpan / 2 + i * unit + dashLength / 2;
            const width = dashLength;
            const shadow = addBox(
                environment,
                width + 0.06,
                0.008,
                0.05,
                dashShadowMat,
                x,
                groundY + 0.004,
                laneMarkingZ
            );
            shadow.castShadow = false;
            shadow.receiveShadow = false;
            shadow.userData.baseX = x;
            groundMarkers.push(shadow);
            const dash = addBox(
                environment,
                width,
                0.012,
                0.07,
                dashMat,
                x,
                groundY + 0.011,
                laneMarkingZ
            );
            dash.castShadow = false;
            dash.receiveShadow = false;
            dash.userData.baseX = x;
            groundMarkers.push(dash);
        }

        createPlayer();
        applyRoundTheme(Number.isFinite(s.roundIndex) ? s.roundIndex : 0, true);
    }

    function applyRoundTheme(roundIndex, force = false) {
        const index = Math.max(0, Math.min(ROUND_THEMES.length - 1, roundIndex | 0));
        if (!force && index === activeThemeIndex) return;
        activeThemeIndex = index;
        const theme = ROUND_THEMES[index];

        scene.background = new THREE.Color(theme.background);
        if (!scene.fog) scene.fog = new THREE.Fog(theme.fog, theme.fogNear || 20, theme.fogFar || 60);
        scene.fog.color.set(theme.fog);
        // Fog starts closer than before so distant buildings soften into the
        // haze instead of competing with the runner for contrast.
        scene.fog.near = theme.fogNear || 20;
        scene.fog.far = theme.fogFar || 60;

        if (ambientLight) {
            ambientLight.color.set(theme.hemi);
            ambientLight.groundColor.set(theme.groundLight);
            // Scaled down from the old 1.1–1.3 range to sit under the key
            // light rather than beside it — direct sun now does the modeling,
            // ambient just keeps shadow cores from going pure black.
            ambientLight.intensity = index === 3 ? 0.88 : (index === 2 ? 0.92 : 1.05);
        }
        if (keyLight) {
            keyLight.color.set(theme.sunlight);
            keyLight.intensity = theme.sunIntensity;
            keyLight.position.set(index === 2 ? -8 : -9, index === 1 ? 15 : 12, 13);
        }
        if (fillLight) {
            // Fill stays low and roughly constant — it's there to keep the
            // runner's far side readable, not to light the scene.
            fillLight.intensity = index === 3 ? 0.34 : 0.4;
        }
        if (skyMaterial) {
            const previous = skyMaterial.map;
            skyMaterial.map = skyTexture(theme);
            skyMaterial.needsUpdate = true;
            if (previous) previous.dispose();
        }
        if (sunSprite && layout) {
            if (theme.stars) {
                sunTargetOpacity = 0;
            } else {
                sunTargetX = (theme.solarX - 0.5) * layout.worldWidth;
                sunTargetScale = (theme.solarRadius || 50) / 18;

                // Map solarY against the camera's ACTUAL current top/bottom
                // (not a hardcoded ±5) so this stays correct no matter how
                // the frustum is shifted, and clamp so the sprite's own size
                // can never poke past the top edge of the frame.
                const frustumHeight = camera.top - camera.bottom;
                const rawY = camera.top - theme.solarY * frustumHeight;
                const halfSunHeight = sunTargetScale / 2;
                const maxY = camera.top - halfSunHeight - 0.15; // small margin
                sunTargetY = Math.min(rawY, maxY);

                sunTargetOpacity = 1;
                sunSprite.material.color.set(theme.solarColor || '#fff2cf');
            }
        }
        buildingMaterials.forEach(material => material.color.set(theme.buildingTint));
        windowMaterials.forEach(material => {
            if (material.emissiveIntensity !== undefined) {
                material.emissiveIntensity = theme.windowGlow;
            }
        });
        lampMaterials.forEach(material => {
            material.emissiveIntensity = theme.lampGlow;
        });
        if (roadMaterial) roadMaterial.color.set('#ffffff');
        if (curbMaterial) curbMaterial.color.set(theme.curb);
        if (sidewalkMaterial) {
            // Less lift toward white than before — the footpath was coming out
            // bright enough to look like painted plastic rather than aged
            // poured concrete, especially once it's correctly sitting in
            // shadow near the building line instead of out in open light.
            sidewalkMaterial.color.set(theme.curb).lerp(new THREE.Color('#ffffff'), 0.28);
        }
        if (roadSheenMaterial) roadSheenMaterial.color.set(theme.sheen);
    }

    function createJointedLimb(parent, x, y, z, upperLength, lowerLength, radius, material, shoeMaterial = null, isLeg = false) {
        const upper = new THREE.Group();
        upper.position.set(x, y, z);
        parent.add(upper);
        mesh(new THREE.CapsuleGeometry(radius, upperLength, 5, 12), material,
            upper, { x: 0, y: -upperLength * 0.5, z: 0 });

        const lower = new THREE.Group();
        lower.position.y = -upperLength;
        upper.add(lower);
        mesh(new THREE.CapsuleGeometry(radius * 0.84, lowerLength, 5, 12), material,
            lower, { x: 0, y: -lowerLength * 0.5, z: 0 });

        if (isLeg && shoeMaterial) {
            addBox(lower, 0.38, 0.15, 0.23, shoeMaterial, 0.12, -lowerLength - 0.01, 0.015);
            addBox(lower, 0.39, 0.045, 0.235, mat('#d0ccc4', 0.78), 0.13, -lowerLength - 0.085, 0.018);
            addBox(lower, 0.18, 0.035, 0.24, mat('#8b8b87', 0.75), 0.02, -lowerLength - 0.09, 0.02);
        } else {
            mesh(new THREE.SphereGeometry(radius * 0.82, 12, 10), mat('#b77c5b', 0.82),
                lower, { x: 0.01, y: -lowerLength - 0.04, z: 0.015 });
        }

        return { upper, lower };
    }

    function createPlayer() {
        if (player) {
            characterLayer.remove(player);
            disposeTree(player);
        }
        if (playerShadow) {
            characterLayer.remove(playerShadow);
            disposeTree(playerShadow);
        }

        const group = new THREE.Group();
        characterLayer.add(group);
        player = group;

        // Skin and hair pulled off their old near-matte roughness — real skin
        // and hair both carry a soft highlight under direct light, which is
        // one of the strongest "cartoon vs. photographic" tells at this scale.
        const skin = mat('#b77b5e', 0.56);
        const skinShade = mat('#8d5844', 0.62);
        // A warm stone shirt instead of near-white — the old tone washed
        // out against pale skies. This keeps enough value contrast to read
        // against every round's background, bright or dark, without going flat.
        const shirt = mat('#d8cfb9', 0.74);
        const shirtShadow = mat('#aea386', 0.78);
        const shirtSeam = mat('#948a71', 0.82);
        const pants = mat('#202832', 0.82);
        const pantsHighlight = mat('#39424b', 0.78);
        const shoes = mat('#1b2026', 0.52, 0.12);
        const hair = mat('#171719', 0.42, 0.05);
        const hairHighlight = mat('#29282a', 0.46, 0.05);
        const backpack = mat('#20272e', 0.78, 0.05);
        const backpackTrim = mat('#59616a', 0.68, 0.14);

        // Backpack with padded body, outer pocket, seams and shoulder straps.
        const bag = new THREE.Group();
        bag.position.set(-0.39, 1.34, -0.20);
        group.add(bag);
        const bagBody = mesh(new THREE.BoxGeometry(0.49, 0.77, 0.34), backpack, bag,
            { x: 0, y: 0, z: 0 });
        bagBody.rotation.z = -0.06;
        addBox(bag, 0.39, 0.24, 0.055, backpackTrim, 0.015, -0.20, 0.19);
        addBox(bag, 0.12, 0.045, 0.065, mat('#b8a46e', 0.65, 0.25), 0.02, -0.20, 0.225);
        addBox(bag, 0.035, 0.64, 0.055, backpackTrim, 0.22, 0.03, 0.14);
        addBox(bag, 0.035, 0.64, 0.055, backpackTrim, -0.20, 0.03, 0.14);
        const strapBack = mat('#151b21', 0.9);
        addBox(group, 0.11, 0.78, 0.07, strapBack, -0.20, 1.42, 0.22);

        // Shirt body, leaning into the run.
        const torso = new THREE.Group();
        torso.position.set(0, 1.44, 0);
        torso.rotation.z = -0.10;
        group.add(torso);
        mesh(new THREE.CapsuleGeometry(0.285, 0.59, 7, 16), shirt, torso,
            { x: 0.015, y: 0, z: 0 });
        mesh(new THREE.CapsuleGeometry(0.245, 0.2, 5, 12), pants, group,
            { x: -0.005, y: 0.91, z: -0.01 });

        // Shirt placket, buttons, chest pocket, hem and collar.
        addBox(torso, 0.035, 0.60, 0.025, shirtShadow, 0.12, -0.015, 0.277);
        for (let i = 0; i < 4; i++) {
            mesh(new THREE.SphereGeometry(0.018, 8, 6), mat('#8b8e8c', 0.5, 0.08), torso,
                { x: 0.13, y: 0.19 - i * 0.13, z: 0.298 });
        }
        addBox(torso, 0.19, 0.17, 0.025, shirtShadow, 0.205, -0.05, 0.23);
        addBox(torso, 0.205, 0.025, 0.028, shirtSeam, 0.205, 0.04, 0.245);
        addBox(torso, 0.32, 0.07, 0.03, shirtShadow, 0, -0.47, 0.21);
        const collarLeft = mesh(new THREE.ConeGeometry(0.12, 0.25, 4), shirt, torso,
            { x: 0.14, y: 0.40, z: 0.12 });
        collarLeft.rotation.z = Math.PI * 0.50;
        const collarRight = mesh(new THREE.ConeGeometry(0.12, 0.25, 4), shirt, torso,
            { x: -0.10, y: 0.40, z: 0.12 });
        collarRight.rotation.z = -Math.PI * 0.50;

        // Neck and sculpted head profile.
        mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.22, 16), skin, group,
            { x: 0.055, y: 1.94, z: 0.015 });
        const headGroup = new THREE.Group();
        headGroup.position.set(0.075, 2.18, 0.015);
        group.add(headGroup);
        const head = mesh(new THREE.SphereGeometry(0.255, 28, 22), skin, headGroup,
            { x: 0, y: 0, z: 0 });
        head.scale.set(0.88, 1.06, 0.88);
        // Ear and nose sized against the head's own radius (~0.22) rather
        // than larger than it — the old sizes read as oversized features.
        mesh(new THREE.SphereGeometry(0.058, 16, 12), skin, headGroup,
            { x: -0.2, y: -0.02, z: 0.155 });
        mesh(new THREE.SphereGeometry(0.023, 10, 8), skinShade, headGroup,
            { x: -0.218, y: -0.02, z: 0.205 });

        // Nose, brow, eye and mouth are placed on the visible side profile.
        mesh(new THREE.SphereGeometry(0.042, 14, 10), skin, headGroup,
            { x: 0.218, y: -0.05, z: 0.048 });
        mesh(new THREE.SphereGeometry(0.026, 10, 8), mat('#17191d', 0.6), headGroup,
            { x: 0.105, y: 0.04, z: 0.211 });
        mesh(new THREE.SphereGeometry(0.03, 10, 8), hair, headGroup,
            { x: 0.105, y: 0.075, z: 0.212 });
        addBox(headGroup, 0.085, 0.016, 0.02, hair, 0.09, 0.085, 0.2);
        addBox(headGroup, 0.085, 0.014, 0.015, skinShade, 0.175, -0.14, 0.175);

        // Wavy dark hair, sized to hug the skull instead of ballooning past
        // the face — the cap now sits just outside the head radius (0.255)
        // rather than noticeably wider than it, with smaller, tighter curls.
        const cap = mesh(new THREE.SphereGeometry(0.255, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
            hair, headGroup, { x: -0.02, y: 0.09, z: -0.015 });
        cap.scale.set(0.96, 0.8, 0.9);
        const curls = [
            [-0.145, 0.135, 0.07, 0.075], [-0.05, 0.235, 0.045, 0.08],
            [0.065, 0.225, 0.052, 0.072], [0.16, 0.175, 0.022, 0.06],
            [-0.19, 0.05, 0.09, 0.064], [-0.175, -0.035, 0.052, 0.052]
        ];
        curls.forEach((c, i) => {
            const curl = mesh(new THREE.SphereGeometry(c[3], 12, 10),
                i % 2 ? hairHighlight : hair, headGroup,
                { x: c[0], y: c[1], z: c[2] });
            curl.scale.set(1.12, 0.78, 0.9);
        });

        // Articulated legs and arms. Upper/lower segments animate independently.
        const leftLeg = createJointedLimb(group, -0.13, 0.88, 0.12,
            0.39, 0.43, 0.115, pants, shoes, true);
        const rightLeg = createJointedLimb(group, 0.13, 0.88, -0.10,
            0.39, 0.43, 0.115, pants, shoes, true);
        const leftArm = createJointedLimb(group, -0.25, 1.72, 0.15,
            0.39, 0.39, 0.082, shirt, null, false);
        const rightArm = createJointedLimb(group, 0.23, 1.72, -0.12,
            0.39, 0.39, 0.082, shirt, null, false);

        // Shirt cuffs and pant seam details visible from the side.
        addBox(leftArm.upper, 0.17, 0.07, 0.18, shirtShadow, 0, -0.36, 0.01);
        addBox(rightArm.upper, 0.17, 0.07, 0.18, shirtShadow, 0, -0.36, 0.01);
        addBox(leftLeg.upper, 0.035, 0.58, 0.02, pantsHighlight, 0.08, -0.17, 0.104);
        addBox(rightLeg.upper, 0.035, 0.58, 0.02, pantsHighlight, 0.08, -0.17, -0.09);

        // Small tailoring details help the character read as a person, not a mannequin.
        const belt = mat('#242a30', 0.64, 0.12);
        const buckle = mat('#b5b9b8', 0.28, 0.72);
        addBox(group, 0.49, 0.075, 0.29, belt, 0, 0.985, 0.045);
        addBox(group, 0.105, 0.10, 0.035, buckle, 0.02, 0.985, 0.205);
        addBox(group, 0.22, 0.018, 0.022, pantsHighlight, -0.15, 0.79, 0.12);
        addBox(group, 0.22, 0.018, 0.022, pantsHighlight, 0.16, 0.79, 0.12);

        // Pocket stitching and subtle sleeve folds.
        addBox(torso, 0.012, 0.15, 0.018, shirtSeam, 0.29, -0.08, 0.13);
        addBox(torso, 0.19, 0.012, 0.02, shirtSeam, 0.205, -0.13, 0.235);
        for (const arm of [leftArm, rightArm]) {
            addBox(arm.upper, 0.16, 0.018, 0.19, shirtSeam, 0, -0.22, 0.055);
            addBox(arm.upper, 0.14, 0.018, 0.19, shirtShadow, 0, -0.29, 0.055);
        }

        // Watch on the nearer wrist and visible laces on both shoes.
        const watchCase = mat('#303b45', 0.28, 0.74);
        const watchFace = new THREE.MeshBasicMaterial({ color: '#9ed3dc' });
        addBox(leftArm.lower, 0.15, 0.085, 0.19, watchCase, 0.015, -0.70, 0.07);
        addBox(leftArm.lower, 0.095, 0.055, 0.012, watchFace, 0.015, -0.70, 0.172);
        for (const leg of [leftLeg, rightLeg]) {
            for (let i = 0; i < 3; i++) {
                const lace = addBox(leg.lower, 0.13, 0.018, 0.018, mat('#d3d4d1', 0.8),
                    0.13, -0.48 - i * 0.045, 0.142);
                lace.rotation.z = -0.16;
            }
        }

        group.userData.rig = { leftLeg, rightLeg, leftArm, rightArm, torso, head, headGroup, bag };

        // Match the original robot shield: a simple pale-blue filled circle
        // with one dashed outline. It stays upright even during a dive.
        if (shieldVisual) {
            characterLayer.remove(shieldVisual);
            disposeTree(shieldVisual);
        }
        shieldVisual = new THREE.Group();
        const shieldRadius = 40 * layout.scale;
        const shieldFill = mesh(
            new THREE.CircleGeometry(shieldRadius, 64),
            new THREE.MeshBasicMaterial({
                color: '#bfe3ff',
                transparent: true,
                opacity: 0.28,
                depthWrite: false,
                depthTest: false
            }),
            shieldVisual
        );
        shieldFill.renderOrder = 10;

        // The original 2D shield uses a 7px dash followed by a 6px gap.
        const dashPositions = [];
        const dashCount = 19;
        const cycle = (Math.PI * 2) / dashCount;
        const dashArc = cycle * (7 / 13);
        for (let dash = 0; dash < dashCount; dash++) {
            const startAngle = dash * cycle;
            const segments = 5;
            for (let segment = 0; segment < segments; segment++) {
                const a0 = startAngle + dashArc * segment / segments;
                const a1 = startAngle + dashArc * (segment + 1) / segments;
                dashPositions.push(
                    Math.cos(a0) * shieldRadius, Math.sin(a0) * shieldRadius, 0.012,
                    Math.cos(a1) * shieldRadius, Math.sin(a1) * shieldRadius, 0.012
                );
            }
        }
        const dashGeometry = new THREE.BufferGeometry();
        dashGeometry.setAttribute('position', new THREE.Float32BufferAttribute(dashPositions, 3));
        const dashOutline = new THREE.LineSegments(
            dashGeometry,
            new THREE.LineBasicMaterial({
                color: '#6fb2f0',
                transparent: true,
                opacity: 1,
                depthTest: false
            })
        );
        dashOutline.renderOrder = 11;
        shieldVisual.add(dashOutline);
        shieldVisual.visible = false;
        characterLayer.add(shieldVisual);

        playerShadow = mesh(new THREE.CircleGeometry(0.62, 32),
    new THREE.MeshBasicMaterial({
        color: '#15191e',
        transparent: true,
        opacity: 0.23,
        depthWrite: false
    }),
    characterLayer,
    { x: 0, y: layout.groundY + 0.015, z: ROAD_LANE_Z }
);

playerShadow.rotation.x = -Math.PI / 2;
playerShadow.scale.set(1, 0.2, 1);
    }

    function createObstacle(o) {
        const group = new THREE.Group();
        const scale = layout.scale;
        const cardboard = new THREE.MeshStandardMaterial({
            map: cardboardTexture(), color: '#c7a87c', roughness: 0.93, metalness: 0.015
        });
        const cardboardSide = mat('#5e4430', 0.95);
        const tape = mat('#e9d19a', 0.48, 0.04);
        // Brushed-metal look needs more contrast between roughness and
        // metalness than a mid-value guess — pushed toward an actual metal
        // response (lower roughness, higher metalness) instead of plastic.
        const darkMetal = mat('#354654', 0.26, 0.74);
        const hazardRed = mat('#b6513f', 0.38, 0.12);


        if (o.type === 'crate') {
            // A corrugated parcel with taped seams, reinforced corners and a shipping label.
            const w = Math.max(0.95, o.w * scale);
            const h = Math.max(0.78, o.h * scale);
            addBox(group, w, h, 0.92, cardboard, 0, h / 2, 0);
            addBox(group, w * 0.98, 0.07, 0.94, cardboardSide, 0, h * 0.5, 0.02);
            addBox(group, 0.13, h * 0.99, 0.95, tape, 0, h / 2, 0.49);
            addBox(group, w * 0.96, 0.09, 0.95, tape, 0, h - 0.055, 0.49);
            for (const x of [-w * 0.46, w * 0.46]) {
                addBox(group, 0.035, h * 0.94, 0.035, cardboardSide, x, h / 2, 0.48);
            }
            // The original centre tape sits proud of the crate face. Put the label
            // on a raised front plate so it cannot disappear inside the tape geometry.
            const labelW = Math.max(0.88, w * 0.91);
            const labelH = Math.max(0.48, h * 0.64);
            const labelY = h * 0.57;
            addBox(group, labelW + 0.14, labelH + 0.14, 0.065,
                mat('#e6c77d', 0.42, 0.16), 0.06, labelY, 1.002);
            addBox(group, labelW + 0.08, labelH + 0.08, 0.055,
                mat('#142637', 0.34, 0.18), 0.06, labelY, 1.028);
            const sticker = mesh(new THREE.PlaneGeometry(labelW, labelH),
                new THREE.MeshBasicMaterial({
                    map: labelTexture(o.label || 'RESUME', '#173449', '#fff4d7'),
                    toneMapped: false,
                    depthWrite: false
                }),
                group, { x: 0.06, y: labelY, z: 1.061 });
            sticker.renderOrder = 8;
            group.position.set((o.x + o.w / 2 - layout.LW / 2) * scale, layout.groundY, 1.3);

        } else if (o.type === 'flag') {
            // Hanging interview/rejection banner with a steel rail and weighted lower hem.
            const poleH = 4.75;
            addBox(group, 0.09, poleH, 0.12, darkMetal, -0.05, poleH / 2, 0);
            addBox(group, 0.10, poleH, 0.12, darkMetal, 0.05, poleH / 2, -0.1);
            addBox(group, 1.5, 0.09, 0.13, darkMetal, 0, poleH, 0);
            const signW = Math.max(1.85, o.w * scale * 1.35);
            const bannerTexture = labelTexture(o.label || 'REJECT', '#842b35', '#fff8e9');
            const fabric = new THREE.MeshBasicMaterial({
                map: bannerTexture, side: THREE.DoubleSide, toneMapped: false
            });
            const banner = mesh(new THREE.PlaneGeometry(signW, 2.45, 8, 4), fabric,
                group, { x: 0, y: 3.12, z: 0.16 });
            const positions = banner.geometry.attributes.position;
            for (let i = 0; i < positions.count; i++) {
                const x = positions.getX(i);
                const y = positions.getY(i);
                positions.setZ(i, Math.sin((x / signW) * Math.PI * 4) * 0.045 * (1 - Math.abs(y) / 1.3));
            }
            positions.needsUpdate = true;
            banner.geometry.computeVertexNormals();
            addBox(group, signW + 0.1, 0.10, 0.14, darkMetal, 0, 4.38, 0.16);
            addBox(group, signW + 0.1, 0.10, 0.14, darkMetal, 0, 1.88, 0.16);
            for (let i = 0; i < 5; i++) {
                mesh(new THREE.SphereGeometry(0.045, 8, 6), tape, group,
                    { x: -signW * 0.43 + i * signW * 0.215, y: 4.37, z: 0.25 });
            }
            group.position.set((o.x + o.w / 2 - layout.LW / 2) * scale, layout.groundY - 0.5, 1.4);
            group.userData.banner = banner;

        } else if (o.type === 'drone') {
            // Recruiter/security drone with four arms, rotors, camera and status lights.
            const shell = mat('#596570', 0.4, 0.54);
            const shellDark = mat('#222d37', 0.34, 0.68);
            const droneBody = mesh(new THREE.CapsuleGeometry(0.30, 0.76, 6, 16), shell,
                group, { x: 0, y: 0, z: 0 });
            droneBody.rotation.z = Math.PI / 2;
            const belly = mesh(new THREE.SphereGeometry(0.25, 16, 12), shellDark,
                group, { x: 0.02, y: -0.18, z: 0.08 });
            const cameraLens = mesh(new THREE.SphereGeometry(0.095, 16, 12),
                new THREE.MeshStandardMaterial({ color: '#192a36', metalness: 0.82, roughness: 0.15,
                    emissive: '#3d8fbd', emissiveIntensity: 0.65 }),
                group, { x: 0.32, y: -0.02, z: 0.23 });
            const propellers = [];
            for (const [x, z] of [[-0.78, -0.32], [-0.78, 0.32], [0.78, -0.32], [0.78, 0.32]]) {
                addBox(group, 0.72, 0.06, 0.07, shellDark, x * 0.5, 0.05, z);
                const rotor = mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.045, 24), shellDark,
                    group, { x, y: 0.12, z });
                rotor.rotation.x = Math.PI / 2;
                propellers.push(rotor);
                const blade = addBox(group, 0.49, 0.025, 0.055, mat('#b5bec4', 0.42, 0.55), x, 0.15, z);
                propellers.push(blade);
            }
            const redLight = mesh(new THREE.SphereGeometry(0.055, 10, 8),
                new THREE.MeshBasicMaterial({ color: '#f04f4f' }), group,
                { x: -0.4, y: -0.13, z: 0.24 });
            const greenLight = mesh(new THREE.SphereGeometry(0.055, 10, 8),
                new THREE.MeshBasicMaterial({ color: '#75d68b' }), group,
                { x: 0.4, y: -0.13, z: 0.24 });
            group.position.set((o.x + o.w / 2 - layout.LW / 2) * scale,
                (layout.GY - o.y) * scale + layout.groundY, 1.55);
            group.userData.propellers = propellers;

        } else {
            // Heavy rubber pressure ball with raised seam rings and reflective panels.
            const ball = mesh(new THREE.SphereGeometry(0.62, 32, 24),
                mat('#9a4a3d', 0.46, 0.08), group, { x: 0, y: 0.62, z: 0 });
            ball.scale.set(1.12, 0.95, 0.95);
            const seamMat = mat('#d6b29a', 0.6, 0.08);
            const seam1 = mesh(new THREE.TorusGeometry(0.48, 0.025, 8, 40), seamMat,
                group, { x: 0, y: 0.62, z: 0.43 });
            seam1.scale.set(1.15, 1.0, 0.72);
            const seam2 = mesh(new THREE.TorusGeometry(0.48, 0.025, 8, 40), seamMat,
                group, { x: 0, y: 0.62, z: 0.43 });
            seam2.rotation.z = Math.PI / 2;
            seam2.scale.set(1.15, 1.0, 0.72);
            group.position.set((o.x + o.w / 2 - layout.LW / 2) * scale, layout.groundY, 1.45);
            group.userData.ball = ball;
        }
        return group;
    }

    function createCoin(item) {
        const group = new THREE.Group();
        const gold = new THREE.MeshStandardMaterial({
            color: '#f3c34f', metalness: 0.86, roughness: 0.2,
            emissive: '#80500d', emissiveIntensity: 0.24
        });
        const rim = mat('#a96c17', 0.24, 0.9);
        mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.105, 36), rim, group).rotation.x = Math.PI / 2;
        const face = mesh(new THREE.CircleGeometry(0.245, 36), gold, group, { x: 0, y: 0, z: 0.06 });
        const inner = mesh(new THREE.TorusGeometry(0.185, 0.018, 8, 36),
            mat('#ffedb3', 0.2, 0.75), group, { x: 0, y: 0, z: 0.075 });
        const emblemTexture = makeCanvasTexture((g, w, h) => {
            g.clearRect(0, 0, w, h);
            g.fillStyle = '#fff4c7';
            g.font = '900 118px Arial';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('$', w / 2, h / 2 + 4);
        }, 256, 256);
        const emblem = mesh(new THREE.PlaneGeometry(0.25, 0.25),
            new THREE.MeshBasicMaterial({ map: emblemTexture, transparent: true }),
            group, { x: 0, y: 0, z: 0.085 });
        group.userData.face = face;
        group.userData.inner = inner;
        group.userData.emblem = emblem;
        group.position.set((item.x - layout.LW / 2) * layout.scale,
            layout.groundY + item.h * layout.scale, 2.0);
        return group;
    }

    function createPower(item) {
        const group = new THREE.Group();
        const isShield = item.kind === 'shield';

        if (isShield) {
            const color = '#86c9ec';
            const core = mesh(new THREE.OctahedronGeometry(0.4, 1),
                new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.22, emissive: color, emissiveIntensity: 0.5 }), group);
            const ring = mesh(new THREE.TorusGeometry(0.55, 0.035, 8, 32), mat('#f5dfbd', 0.35, 0.45), group);
            ring.rotation.x = Math.PI / 2;
            group.userData.core = core;
            return group;
        }

        // --- Coffee mug: body, rim, handle, coffee, glow pad, steam puffs ---
        const mugMat = mat('#fdf7ec', 0.46, 0.03);
        const handleMat = mat('#f1e6d2', 0.46, 0.03);
        const coffeeMat = new THREE.MeshStandardMaterial({
            color: '#5a3621', roughness: 0.28, metalness: 0.08,
            emissive: '#3a2012', emissiveIntensity: 0.3
        });

        mesh(new THREE.CylinderGeometry(0.30, 0.26, 0.52, 22), mugMat, group, { x: 0, y: -0.02, z: 0 });
        const rim = mesh(new THREE.TorusGeometry(0.30, 0.025, 8, 24), mugMat, group, { x: 0, y: 0.24, z: 0 });
        rim.rotation.x = Math.PI / 2;

        const coffee = mesh(new THREE.CircleGeometry(0.265, 22), coffeeMat, group, { x: 0, y: 0.245, z: 0 });
        coffee.rotation.x = -Math.PI / 2;

        const handle = mesh(new THREE.TorusGeometry(0.16, 0.045, 10, 20, Math.PI * 1.3), handleMat,
            group, { x: 0.32, y: -0.02, z: 0 });
        handle.rotation.z = -Math.PI * 0.15;

        const ring = mesh(new THREE.TorusGeometry(0.5, 0.03, 8, 28), mat('#f3b974', 0.35, 0.4),
            group, { x: 0, y: -0.42, z: 0 });
        ring.rotation.x = Math.PI / 2;

        const puffMat = new THREE.MeshBasicMaterial({ color: '#fff6e4', transparent: true, opacity: 0.55, depthWrite: false });
        const puffA = mesh(new THREE.SphereGeometry(0.05, 10, 8), puffMat.clone(), group, { x: -0.07, y: 0.42, z: 0.02 });
        const puffB = mesh(new THREE.SphereGeometry(0.045, 10, 8), puffMat.clone(), group, { x: 0.08, y: 0.5, z: 0.02 });
        puffA.castShadow = false; puffB.castShadow = false;

        group.userData.coffee = coffee;
        group.userData.puffs = [puffA, puffB];
        return group;
    }

    function createDoor(door) {
        const group = new THREE.Group();
        const frame = mat('#9aaab4', 0.30, 0.72);
        const frameDark = mat('#344654', 0.34, 0.56);
        const frameHighlight = mat('#e1e7e8', 0.22, 0.72);
        const glass = new THREE.MeshStandardMaterial({
            color: '#b8d9e5', roughness: 0.18, metalness: 0.24,
            transparent: true, opacity: 0.36
        });

        // Full-height frame shell. This part never moves.
        addBox(group, 0.19, 4.55, 0.28, frame, -1.27, 2.275, 0);
        addBox(group, 0.19, 4.55, 0.28, frame, 1.27, 2.275, 0);
        addBox(group, 2.72, 0.20, 0.30, frame, 0, 4.55, 0);
        addBox(group, 2.34, 0.12, 0.30, frameHighlight, 0, 0.11, 0.035);

        const doorW = 2.28, doorH = 3.92, doorY = 2.20;
        const halfW = doorW / 2 - 0.02;
        const panelTexture = doorPanelTexture(door.label || 'OFFER', !!door.final);

        // Each leaf is its own group, pivoting at the outer frame edge so it
        // swings open like a real double door instead of sliding or fading.
        function buildLeaf(sign) {
            const pivot = new THREE.Group();
            pivot.position.set(sign * 1.13, 0, 0.035);
            group.add(pivot);

            const texture = panelTexture.clone();
            texture.wrapS = THREE.ClampToEdgeWrapping;
            texture.repeat.set(0.5, 1);
            texture.offset.set(sign < 0 ? 0 : 0.5, 0);

            const localX = -sign * halfW / 2;
            const face = mesh(
                new THREE.PlaneGeometry(halfW, doorH),
                new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
                pivot,
                { x: localX, y: doorY, z: 0 }
            );
            face.renderOrder = 8;

            addBox(pivot, halfW * 0.92, doorH - 0.03, 0.07, glass, localX, doorY, -0.1);
            addBox(pivot, 0.05, 0.68, 0.07, frameHighlight, -sign * 0.2, 1.95, 0.17);

            return pivot;
        }

        const leftPivot = buildLeaf(-1);
        const rightPivot = buildLeaf(1);

        // Static inner trim either side of the hinge line, plus the transom.
        addBox(group, 0.10, 4.08, 0.13, frameDark, -1.13, 2.20, 0.105);
        addBox(group, 0.10, 4.08, 0.13, frameDark, 1.13, 2.20, 0.105);
        addBox(group, 2.28, 0.12, 0.13, frameDark, 0, 4.18, 0.105);

        // Warm lobby glow, visible through the gap once the leaves swing open.
        const lobbyGlow = mesh(
            new THREE.PlaneGeometry(2.02, 3.5),
            new THREE.MeshBasicMaterial({
                color: '#ffe0ad', transparent: true, opacity: 0.12,
                depthWrite: false
            }),
            group,
            { x: 0, y: 2.02, z: -0.22 }
        );
        lobbyGlow.renderOrder = -1;

        addBox(group, 2.86, 0.20, 1.08, mat('#aab3b5', 0.7, 0.12), 0, -0.09, 0.27);
        addBox(group, 2.62, 0.08, 0.98, mat('#e1dfd7', 0.62, 0.04), 0, -0.20, 0.27);

        group.position.set(
            (door.x + door.w / 2 - layout.LW / 2) * layout.scale,
            layout.groundY,
            1.55
        );
        group.userData.leftPivot = leftPivot;
        group.userData.rightPivot = rightPivot;
        return group;
    }

    function syncMap(map, items, create, update) {
        const active = new Set(items);
        for (const [key, object] of map) {
            if (!active.has(key)) {
                worldItems.remove(object);
                disposeTree(object);
                map.delete(key);
            }
        }
        for (const item of items) {
            let object = map.get(item);
            if (!object) {
                object = create(item);
                map.set(item, object);
                worldItems.add(object);
            }
            update(object, item);
        }
    }

    let slideBlend = 0;
    let lastPlayerAnimTime = 0;
    let deadBlend = 0;
    let deadSide = 1;
    let wasDead = false;

    function updatePlayer(s, elapsed) {
        if (!player) createPlayer();

        const scale = layout.scale;
        const sizeScale = scale / (10 / 338);
        const x = (s.PX - s.LW / 2) * scale;
        const rig = player.userData.rig;
        const running = s.state === 'playing' || s.state === 'countdown' || s.state === 'menu';
        const phase = s.runPhase || elapsed * 7;
        const swing = running ? Math.sin(phase) * 0.72 : 0;
        const airborne = s.py > 1 || s.vy > 0;
        const sliding = !!s.sliding && !airborne;

        // Out of lives: the run is over and the character goes down, rather
        // than standing through the "You lose" screen. Picks a fall side
        // once per death so it doesn't re-roll every frame.
        const isDead = s.result === 'lose' && (s.state === 'ending' || s.state === 'over');
        if (isDead && !wasDead) deadSide = Math.random() < 0.5 ? 1 : -1;
        wasDead = isDead;

        const frameDelta = Math.max(0, Math.min(0.05, elapsed - lastPlayerAnimTime));
        lastPlayerAnimTime = elapsed;
        slideBlend = THREE.MathUtils.damp(slideBlend, sliding ? 1 : 0, 13, frameDelta);
        // A touch slower than the slide so the knockback reads as a real
        // stumble-and-collapse rather than an instant snap to the ground.
        deadBlend = THREE.MathUtils.damp(deadBlend, isDead ? 1 : 0, 4.5, frameDelta);
        const t = slideBlend;
        const mix = (a, b) => THREE.MathUtils.lerp(a, b, t);

        // Forward dive: the legs lead to the right while the head trails behind.
        // Keep a strong diagonal angle rather than rotating all the way to horizontal.
        const diveAngle = THREE.MathUtils.degToRad(56);
        const slideXOffset = -0.03 * sizeScale * t;
        const slideYOffset = 0.035 * sizeScale * t;
        const y = layout.groundY + s.py * scale + slideYOffset;

        player.position.set(x + slideXOffset, y, ROAD_LANE_Z);
        player.scale.set(sizeScale, sizeScale, sizeScale);

        // The whole body inclines as one piece. No squashing or height reduction.
        rig.torso.position.set(0, 1.44, 0);
        rig.torso.rotation.z = mix(airborne ? -0.17 : -0.10, -0.035);
        rig.headGroup.position.set(0.075, 2.18, 0.015);
        rig.headGroup.rotation.z = mix(airborne ? 0.08 : 0, -0.065);
        rig.bag.position.set(-0.39, 1.34, -0.20);
        rig.bag.rotation.z = mix(0, -0.08);

        // Extend the legs into the direction of travel. A slight knee bend keeps
        // the pose looking like a dive rather than a rigid plank.
        rig.leftLeg.upper.rotation.z = mix(airborne ? 0.52 : swing, 0.02);
        rig.rightLeg.upper.rotation.z = mix(airborne ? -0.56 : -swing, -0.04);
        rig.leftLeg.lower.rotation.z = mix(
            airborne ? -0.85 : Math.max(0, -swing) * 0.7,
            -0.22
        );
        rig.rightLeg.lower.rotation.z = mix(
            airborne ? -0.72 : Math.max(0, swing) * 0.7,
            -0.14
        );

        // Arms sweep back alongside the torso, away from the leading legs.
        rig.leftArm.upper.position.set(-0.25, 1.72, 0.15);
        rig.rightArm.upper.position.set(0.23, 1.72, -0.12);
        rig.leftArm.upper.rotation.z = mix(airborne ? -0.92 : -swing * 0.82, -1.48);
        rig.rightArm.upper.rotation.z = mix(airborne ? 0.88 : swing * 0.82, -1.24);
        rig.leftArm.lower.rotation.z = mix(
            airborne ? -0.36 : -0.18 - Math.max(0, swing) * 0.3,
            0.72
        );
        rig.rightArm.lower.rotation.z = mix(
            airborne ? 0.36 : 0.18 + Math.max(0, -swing) * 0.3,
            0.58
        );

        // Ragdoll overlay: once a life-ending hit lands, limbs go loose and
        // splay out instead of holding a running or airborne shape.
        if (deadBlend > 0.001) {
            const dp = deadBlend;
            rig.torso.rotation.z = THREE.MathUtils.lerp(rig.torso.rotation.z, 0.1 * deadSide, dp);
            rig.headGroup.rotation.z = THREE.MathUtils.lerp(rig.headGroup.rotation.z, -0.16 * deadSide, dp);
            rig.leftLeg.upper.rotation.z = THREE.MathUtils.lerp(rig.leftLeg.upper.rotation.z, 0.5 * deadSide, dp);
            rig.rightLeg.upper.rotation.z = THREE.MathUtils.lerp(rig.rightLeg.upper.rotation.z, -0.32 * deadSide, dp);
            rig.leftLeg.lower.rotation.z = THREE.MathUtils.lerp(rig.leftLeg.lower.rotation.z, -0.55, dp);
            rig.rightLeg.lower.rotation.z = THREE.MathUtils.lerp(rig.rightLeg.lower.rotation.z, -0.28, dp);
            rig.leftArm.upper.rotation.z = THREE.MathUtils.lerp(rig.leftArm.upper.rotation.z, -2.05 * deadSide, dp);
            rig.rightArm.upper.rotation.z = THREE.MathUtils.lerp(rig.rightArm.upper.rotation.z, 1.75 * deadSide, dp);
            rig.leftArm.lower.rotation.z = THREE.MathUtils.lerp(rig.leftArm.lower.rotation.z, 0.35, dp);
            rig.rightArm.lower.rotation.z = THREE.MathUtils.lerp(rig.rightArm.lower.rotation.z, 0.3, dp);
        }

        // Positive rotation tips the head back/left and brings the legs forward/right.
        // 56 degrees gives a clear dive silhouette without lying completely flat.
        const hitTilt = s.shake > 0 && !airborne
            ? Math.sin(elapsed * 32) * 0.025
            : 0;
        // Past a life-ending hit, the whole body keeps toppling — well past
        // the dive angle — until it's lying flat on the ground instead of
        // left standing through the game-over screen.
        const fallAngle = THREE.MathUtils.degToRad(88) * deadSide;
        player.rotation.z = diveAngle * t + hitTilt + fallAngle * deadBlend;
        player.rotation.x = 0.1 * deadSide * deadBlend;

        // Running bounce only applies while upright. The dive glides smoothly.
        if (running && !airborne && t < 0.01 && deadBlend < 0.01) {
            player.position.y += Math.abs(Math.sin(phase * 2)) * 0.025 * sizeScale;
        }

        // Original plain circular shield, independent of the body angle.
        // This matches the old robot's pale fill and dashed blue outline.
        if (shieldVisual) {
            shieldVisual.visible = !!s.shield;
            shieldVisual.position.set(
                x,
                layout.groundY + (28 * scale) + s.py * scale,
                ROAD_LANE_Z + 0.04
            );
        }

        const flicker = s.invuln > 0 && Math.floor(elapsed * 18) % 2 === 0;
        player.visible = !flicker;

        // The ground shadow becomes wider during the forward dive, and wider
        // still once the body is down flat on the ground.

        playerShadow.position.set(
    x + slideXOffset,
    layout.groundY + 0.02,
    ROAD_LANE_Z
);
        const shadowScale = Math.max(0.42, 1 - s.py / 260);
        playerShadow.scale.set(
            shadowScale * sizeScale * (1 + 0.85 * t + 1.1 * deadBlend),
            shadowScale * 0.2 * sizeScale,
            1
        );
        playerShadow.material.opacity = 0.24 * shadowScale;
    }

    function updateWorldMotion(s) {
        if (!layout) return;
        const scrollPx = s.scroll || 0;

        // Each skyline layer moves continuously at its own parallax speed.
        // Objects wrap only after leaving the camera view, so there is no whole-scene snap.
        for (const track of sceneryTracks) {
            const offset = scrollPx * layout.scale * track.speed;
            const half = track.span / 2;
            let x = (track.baseX - offset + half) % track.span;
            if (x < 0) x += track.span;
            track.object.position.x = x - half;
        }

        // Foreground seams and lane markings move faster to sell the runner's speed.
        const offset = (scrollPx * layout.scale * 0.52) % (layout.worldWidth * 3);
        groundMarkers.forEach(marker => {
            if (marker.userData.baseX == null) marker.userData.baseX = marker.position.x;
            let x = (marker.userData.baseX - offset + layout.worldWidth * 1.5) % (layout.worldWidth * 3);
            if (x < 0) x += layout.worldWidth * 3;
            marker.position.x = x - layout.worldWidth * 1.5;
        });

        // A tiny road-texture drift adds motion without shaking the player or camera.
        if (roadMaterial && roadMaterial.map) {
            roadMaterial.map.offset.x = -((scrollPx * layout.scale * 0.035) % 1);
        }
        if (sidewalkMaterial && sidewalkMaterial.map) {
            sidewalkMaterial.map.offset.x = -((scrollPx * layout.scale * 0.012) % 1);
        }
    }

    function updateSun(elapsed) {
        if (!sunSprite) return;
        const dt = Math.max(0, Math.min(0.05, elapsed - lastSunTime));
        lastSunTime = elapsed;
        sunCurX = THREE.MathUtils.damp(sunCurX, sunTargetX, 2.2, dt);
        sunCurY = THREE.MathUtils.damp(sunCurY, sunTargetY, 2.2, dt);
        sunCurScale = THREE.MathUtils.damp(sunCurScale, sunTargetScale, 2.2, dt);
        sunCurOpacity = THREE.MathUtils.damp(sunCurOpacity, sunTargetOpacity, 3, dt);
        sunSprite.position.set(sunCurX, sunCurY, SUN_Z);
        sunSprite.scale.set(sunCurScale, sunCurScale, 1);
        sunSprite.material.opacity = sunCurOpacity;
        sunSprite.visible = sunCurOpacity > 0.01;
    }

    function capture() {
        renderer.render(scene, camera);
        const webglCanvas = renderer.domElement;
        const hudCanvas = document.getElementById('mazeCanvas');
        const output = document.createElement('canvas');
        output.width = webglCanvas.width;
        output.height = webglCanvas.height;
        const context = output.getContext('2d');
        context.drawImage(webglCanvas, 0, 0, output.width, output.height);
        if (hudCanvas) context.drawImage(hudCanvas, 0, 0, output.width, output.height);
        return output;
    }

    function render(s) {
        if (!s || !Number.isFinite(s.LW) || !Number.isFinite(s.LH)) return;
        const key = `${s.LW}|${s.LH}|${s.GY}`;
        if (key !== currentLayout) {
            currentLayout = key;
            buildEnvironment(s);
        }

        applyRoundTheme(Number.isFinite(s.roundIndex) ? s.roundIndex : 0);
        const elapsed = clock.getElapsedTime();
        updateSun(elapsed);
        updatePlayer(s, elapsed);
        updateWorldMotion(s);

        syncMap(obstacleMeshes, (s.obstacles || []).filter(o => !o.dead), createObstacle, (object, item) => {
            const scale = layout.scale;
            const x = (item.x + item.w / 2 - layout.LW / 2) * scale;
            if (item.type === 'crate') object.position.x = x;
            else if (item.type === 'flag') object.position.x = x;
            else if (item.type === 'drone') {
                object.position.x = x;
                object.position.y = layout.groundY + (layout.GY - item.y - Math.sin(item.t * 3) * 6) * scale;
            } else object.position.x = x;
            object.visible = !item.hit || Math.floor(elapsed * 16) % 2 === 0;
            object.position.z = ROAD_LANE_Z;
            if (item.type === 'ball' && object.userData.ball) {
                object.userData.ball.rotation.z = item.rot || elapsed * 2;
            }
            if (item.type === 'drone' && object.userData.propellers) {
                object.userData.propellers.forEach((part, index) => {
                    part.rotation.y = elapsed * (index % 2 ? 26 : -26);
                });
            }
            if (item.type === 'flag' && object.userData.banner) {
                object.userData.banner.rotation.y = Math.sin(elapsed * 2.2 + item.x * 0.01) * 0.055;
            }
        });

        syncMap(coinMeshes, s.coinItems || [], createCoin, (object, item) => {
            object.position.x = (item.x - layout.LW / 2) * layout.scale;
            object.position.y = layout.groundY + item.h * layout.scale;
            object.position.z = ROAD_LANE_Z;
            object.rotation.y = Math.sin((item.spin || 0) + elapsed * 3) * 0.85;
            object.rotation.z = Math.sin((item.spin || 0) + elapsed * 2) * 0.08;
            if (object.userData.inner) object.userData.inner.rotation.z = elapsed * 0.35;
        });

        syncMap(powerMeshes, s.powerItems || [], createPower, (object, item) => {
            object.position.x = (item.x - layout.LW / 2) * layout.scale;
            object.position.y = layout.groundY + item.h * layout.scale + Math.sin(elapsed * 2.5 + (item.t || 0)) * 0.08;
            object.position.z = ROAD_LANE_Z;

            if (item.kind === 'shield') {
                object.rotation.y = elapsed * 0.9;
                object.rotation.z = elapsed * 0.45;
            } else {
                object.rotation.y = Math.sin(elapsed * 1.6 + (item.t || 0)) * 0.35;
                object.rotation.z = 0;

                if (object.userData.coffee) {
                    object.userData.coffee.material.emissiveIntensity = 0.22 + Math.sin(elapsed * 6 + (item.t || 0)) * 0.1;
                }
                if (object.userData.puffs) {
                    object.userData.puffs.forEach((puff, i) => {
                        const phase = elapsed * 1.4 + i * 2.1 + (item.t || 0);
                        const loop = phase % 2.4;
                        puff.position.y = 0.4 + i * 0.08 + loop * 0.22;
                        puff.material.opacity = Math.max(0, 0.6 - loop * 0.28);
                        puff.scale.setScalar(1 + loop * 0.35);
                    });
                }
            }
        });

        syncMap(doorMeshes, s.doors || [], createDoor, (object, item) => {
            object.position.x = (item.x + item.w / 2 - layout.LW / 2) * layout.scale;
            object.position.z = ROAD_LANE_Z;
            const angle = (item.openT || 0) * MAX_DOOR_SWING;
            if (object.userData.leftPivot) object.userData.leftPivot.rotation.y = angle;
            if (object.userData.rightPivot) object.userData.rightPivot.rotation.y = -angle;
        });

        // Subtle camera shake follows the existing hit feedback.
        camera.position.x = s.shake > 0 ? Math.sin(elapsed * 43) * Math.min(0.09, s.shake * 0.004) : 0;
camera.position.y = CAMERA_TILT_HEIGHT + (
    s.shake > 0
        ? Math.cos(elapsed * 37) * Math.min(0.06, s.shake * 0.003)
        : 0
);
        renderer.render(scene, camera);
    }

    function resize() {
        const width = Math.max(1, wrap.clientWidth);
        const height = Math.max(1, wrap.clientHeight);
        renderer.setSize(width, height, false);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        // Keep the logical view proportions; game.js supplies the exact logical layout on render.
    }

    if (typeof ResizeObserver === 'function') {
        new ResizeObserver(resize).observe(wrap);
    } else {
        window.addEventListener('resize', resize);
    }
    resize();
    wrap.classList.add('has-3d');
    window.EscapeInterview3D = { render, capture };
    console.info('[Escape the Interview] 3D renderer ready.');
})();