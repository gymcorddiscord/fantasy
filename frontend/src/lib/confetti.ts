/** Slow falling dots over the whole page, for a moment worth celebrating. Not shown to people who ask for less motion. */
export async function launchConfetti({ colors = ['#ffffff'], duration = 400 }: { colors?: string[]; /** How long new dots keep coming, in ms. */ duration?: number } = {}) {
    const { default: confetti } = await import('canvas-confetti');
    const animationEnd = Date.now() + duration;
    let skew = 1;

    (function frame() {
        const timeLeft = animationEnd - Date.now();
        const ticks = Math.max(200, 500 * (timeLeft / duration));
        skew = Math.max(0.8, skew - 0.001);

        confetti({
            particleCount: 1,
            startVelocity: 0,
            ticks,
            origin: { x: Math.random(), y: Math.random() * skew - 0.2 },
            colors: [colors[Math.floor(Math.random() * colors.length)]],
            shapes: ['circle'],
            disableForReducedMotion: true,
            gravity: 0.4 + Math.random() * 0.2,
            scalar: 0.4 + Math.random() * 0.6,
            drift: Math.random() * 0.8 - 0.4
        });

        if (timeLeft > 0) requestAnimationFrame(frame);
    })();
}
