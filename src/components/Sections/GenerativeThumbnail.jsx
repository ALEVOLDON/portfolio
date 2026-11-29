import React, { useEffect, useRef } from 'react';

const TWO_PI = Math.PI * 2;

const hashString = (str) => {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = (str.charCodeAt(i) + ((hash << 5) - hash)) | 0;
    }
    return hash;
};

// Deterministic Mulberry32 PRNG matching seeded randomness
const createRng = (seed) => {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

// Lightweight seeded 3D Perlin-style value noise in [0, 1] (matches p5.noise behavior)
const createNoise3D = (seed) => {
    const rand = createRng(seed ^ 0x9E3779B9);
    const size = 4096;
    const perlin = new Float32Array(size);
    for (let i = 0; i < size; i++) {
        perlin[i] = rand();
    }

    const scaledCosine = (i) => 0.5 * (1 - Math.cos(i * Math.PI));

    return (x, y, z) => {
        const ax = Math.abs(x);
        const ay = Math.abs(y);
        const az = Math.abs(z);

        let xi = Math.floor(ax);
        let yi = Math.floor(ay);
        let zi = Math.floor(az);
        let xf = ax - xi;
        let yf = ay - yi;
        let zf = az - zi;

        let r = 0;
        let ampl = 0.5;

        for (let o = 0; o < 4; o++) {
            let of = xi + (yi << 4) + (zi << 8);
            const rxf = scaledCosine(xf);
            const ryf = scaledCosine(yf);

            let n1 = perlin[of & 4095];
            n1 += rxf * (perlin[(of + 1) & 4095] - n1);
            let n2 = perlin[(of + 16) & 4095];
            n2 += rxf * (perlin[(of + 17) & 4095] - n2);
            n1 += ryf * (n2 - n1);

            of += 256;
            n2 = perlin[of & 4095];
            n2 += rxf * (perlin[(of + 1) & 4095] - n2);
            let n3 = perlin[(of + 16) & 4095];
            n3 += rxf * (perlin[(of + 17) & 4095] - n3);
            n2 += ryf * (n3 - n2);

            n1 += scaledCosine(zf) * (n2 - n1);
            r += n1 * ampl;
            ampl *= 0.5;

            xi <<= 1; xf *= 2; if (xf >= 1) { xi++; xf--; }
            yi <<= 1; yf *= 2; if (yf >= 1) { yi++; yf--; }
            zi <<= 1; zf *= 2; if (zf >= 1) { zi++; zf--; }
        }

        return r;
    };
};

// Convert p5 HSB(0..255) to CSS rgb tuple
const hsb255ToRgb = (h255, s255, b255 = 255) => {
    const h = ((((h255 % 255) + 255) % 255) / 255) * 6;
    const s = Math.max(0, Math.min(1, s255 / 255));
    const v = Math.max(0, Math.min(1, b255 / 255));

    const i = Math.floor(h);
    const f = h - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);

    let r, g, b;
    switch (i % 6) {
        case 0: r = v; g = t; b = p; break;
        case 1: r = q; g = v; b = p; break;
        case 2: r = p; g = v; b = t; break;
        case 3: r = p; g = q; b = v; break;
        case 4: r = t; g = p; b = v; break;
        default: r = v; g = p; b = q; break;
    }

    return `${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}`;
};

const mapRange = (val, inMin, inMax, outMin, outMax) =>
    outMin + ((val - inMin) / (inMax - inMin)) * (outMax - outMin);

const getThemeHueAndSat = (themeName, hash) => {
    const bucket = Math.abs(hash) % 100;
    switch (themeName) {
        case 'solar':
            return { hue: mapRange(bucket, 0, 100, 10, 45), sat: 220 };
        case 'emerald':
            return { hue: mapRange(bucket, 0, 100, 75, 120), sat: 210 };
        case 'void':
            return { hue: mapRange(bucket, 0, 100, 140, 160), sat: 40 };
        case 'cyber':
        default:
            return { hue: mapRange(bucket, 0, 100, 160, 230), sat: 200 };
    }
};

const GenerativeThumbnail = ({ seedStr = 'default', theme = 'cyber' }) => {
    const containerRef = useRef(null);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return undefined;

        const canvas = document.createElement('canvas');
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.display = 'block';
        container.innerHTML = '';
        container.appendChild(canvas);

        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;

        const hash = hashString(seedStr);
        const rand = createRng(hash);
        const noise3D = createNoise3D(hash);
        const { hue: hueBase, sat } = getThemeHueAndSat(theme, hash);

        let width = Math.max(1, container.offsetWidth);
        let height = Math.max(1, container.offsetHeight);

        const resizeCanvas = () => {
            if (!container) return;
            width = Math.max(1, container.offsetWidth);
            height = Math.max(1, container.offsetHeight);
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.fillStyle = '#0a0a0a';
            ctx.fillRect(0, 0, width, height);
        };

        resizeCanvas();

        const numParticles = 36;
        const particles = Array.from({ length: numParticles }, () => {
            const hue = hueBase + (rand() * 30 - 15);
            return {
                x: rand() * width,
                y: rand() * height,
                vx: rand() * 2 - 1,
                vy: rand() * 2 - 1,
                maxSpeed: 0.5 + rand() * 1.0,
                rgb: hsb255ToRgb(hue, sat, 255)
            };
        });

        let frameCount = 0;
        let rafId = null;
        let isVisible = false;

        const draw = () => {
            if (!isVisible) {
                rafId = null;
                return;
            }

            frameCount += 1;

            ctx.fillStyle = 'rgba(10, 10, 10, 0.2)';
            ctx.fillRect(0, 0, width, height);

            for (let i = 0; i < particles.length; i++) {
                const pt = particles[i];
                const angle = noise3D(pt.x * 0.01, pt.y * 0.01, frameCount * 0.005) * TWO_PI * 4;
                pt.vx += Math.cos(angle) * 0.1;
                pt.vy += Math.sin(angle) * 0.1;

                const speed = Math.hypot(pt.vx, pt.vy);
                if (speed > pt.maxSpeed) {
                    const scale = pt.maxSpeed / speed;
                    pt.vx *= scale;
                    pt.vy *= scale;
                }

                pt.x += pt.vx;
                pt.y += pt.vy;

                if (pt.x > width) pt.x = 0;
                if (pt.x < 0) pt.x = width;
                if (pt.y > height) pt.y = 0;
                if (pt.y < 0) pt.y = height;

                ctx.fillStyle = `rgba(${pt.rgb}, 0.59)`;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, 1.5, 0, TWO_PI);
                ctx.fill();
            }

            ctx.lineWidth = 1;
            for (let i = 0; i < particles.length; i++) {
                const a = particles[i];
                for (let j = i + 1; j < particles.length; j++) {
                    const b = particles[j];
                    const dx = a.x - b.x;
                    const dy = a.y - b.y;
                    const distSq = dx * dx + dy * dy;
                    if (distSq < 2500) {
                        const alpha = 1 - Math.sqrt(distSq) / 50;
                        ctx.strokeStyle = `rgba(${a.rgb}, ${alpha.toFixed(3)})`;
                        ctx.beginPath();
                        ctx.moveTo(a.x, a.y);
                        ctx.lineTo(b.x, b.y);
                        ctx.stroke();
                    }
                }
            }

            rafId = requestAnimationFrame(draw);
        };

        const start = () => {
            if (!isVisible) {
                isVisible = true;
                if (rafId === null) {
                    rafId = requestAnimationFrame(draw);
                }
            }
        };

        const stop = () => {
            isVisible = false;
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
        };

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    start();
                } else {
                    stop();
                }
            },
            { rootMargin: '250px 0px' }
        );
        observer.observe(container);

        const resizeObserver = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(resizeCanvas)
            : null;
        resizeObserver?.observe(container);

        return () => {
            stop();
            observer.disconnect();
            resizeObserver?.disconnect();
            container.innerHTML = '';
        };
    }, [seedStr, theme]);

    return (
        <div
            ref={containerRef}
            className="w-full h-full absolute inset-0 bg-cyber-dark"
            style={{ overflow: 'hidden' }}
        />
    );
};

export default GenerativeThumbnail;
