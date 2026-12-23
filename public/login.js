// Login page: lucide icons, the 換一張 CAPTCHA button and the background grid.
// Kept in a file (not inline) so the Content-Security-Policy can forbid inline scripts.
(function () {
    if (typeof lucide !== 'undefined' && lucide.createIcons) { lucide.createIcons(); }
    const captchaRefresh = document.getElementById('captcha-refresh');
    if (captchaRefresh) {
        captchaRefresh.addEventListener('click', async () => {
            captchaRefresh.disabled = true;
            try {
                const res = await fetch('/api/captcha', { method: 'POST', cache: 'no-store' });
                if (!res.ok) throw new Error('captcha refresh failed');
                const data = await res.json();
                document.getElementById('captcha-image').innerHTML = data.svg;
                document.getElementById('captcha-id').value = data.id;
                const input = document.getElementById('captcha');
                input.value = '';
                input.focus();
            } catch (e) {
                window.location.reload();
            } finally {
                captchaRefresh.disabled = false;
            }
        });
    }
    // Background grid telemetry drawing
    const canvas = document.getElementById('telemetry-bg');
    if (canvas) {
        const ctx = canvas.getContext('2d');
        function resize() { canvas.width = window.innerWidth; canvas.height = window.innerHeight; draw(); }
        function draw() {
            ctx.clearRect(0,0,canvas.width,canvas.height);
            ctx.strokeStyle = 'rgba(0, 240, 255, 0.015)';
            ctx.lineWidth = 1;
            for (let x = 0; x < canvas.width; x += 80) {
                ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
            }
            for (let y = 0; y < canvas.height; y += 80) {
                ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
            }
        }
        window.addEventListener('resize', resize);
        resize();
    }
})();
