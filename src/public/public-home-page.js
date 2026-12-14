function renderPublicHomePage() {
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#09090d">
<meta name="description" content="Virtual Characters Studio — a new creative universe for original virtual characters, cinematic stories and connected production.">
<title>Virtual Characters Studio — Create Beyond Reality</title>
<style>
:root{color-scheme:dark;--ink:#09090d;--paper:#f4eee4;--muted:#a6a1a4;--gold:#d7b77d;--gold-bright:#f0d9a8;--serif:Georgia,"Times New Roman",serif;--sans:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
*{box-sizing:border-box}
html{scroll-behavior:smooth;background:var(--ink)}
body{margin:0;background:var(--ink);color:var(--paper);font-family:var(--sans);-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
a:focus-visible{outline:2px solid var(--gold-bright);outline-offset:5px}
.shell{width:min(1240px,calc(100% - 56px));margin:0 auto}
.site-header{height:88px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(255,255,255,.07)}
.brand{display:flex;align-items:center;gap:12px;letter-spacing:.16em;text-transform:uppercase;font-size:11px;font-weight:650}
.brand-mark{width:31px;height:31px;border:1px solid rgba(215,183,125,.65);border-radius:50%;display:grid;place-items:center;color:var(--gold);font-family:var(--serif);font-size:19px;letter-spacing:0}
.nav{display:flex;align-items:center;gap:34px;color:#c3bdba;font-size:12px;letter-spacing:.04em}
.nav a{transition:color .2s ease}.nav a:hover{color:var(--gold-bright)}
.header-link{border:1px solid rgba(215,183,125,.55);padding:12px 17px;color:var(--gold-bright);font-size:11px;letter-spacing:.12em;text-transform:uppercase}
.hero{min-height:690px;display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:36px;padding:78px 0 84px;position:relative;isolation:isolate}
.hero:before{content:"";position:absolute;z-index:-1;width:620px;height:620px;left:36%;top:4%;background:radial-gradient(circle,rgba(106,76,143,.19),rgba(106,76,143,.04) 42%,transparent 70%);filter:blur(18px)}
.eyebrow{display:flex;align-items:center;gap:12px;color:var(--gold);font-size:10px;font-weight:650;letter-spacing:.25em;text-transform:uppercase}
.eyebrow:before{content:"";width:28px;height:1px;background:var(--gold)}
.hero h1{max-width:640px;margin:25px 0 22px;font-family:var(--serif);font-size:clamp(56px,7.1vw,94px);font-weight:400;line-height:.98;letter-spacing:-.055em}
.hero h1 em{color:var(--gold-bright);font-weight:400}
.hero-copy{max-width:490px;color:#b7b0b0;font-size:15px;line-height:1.9}
.hero-actions{display:flex;align-items:center;gap:24px;flex-wrap:wrap;margin-top:34px}
.primary-link{display:inline-flex;align-items:center;gap:18px;padding:16px 21px;background:linear-gradient(115deg,#e3c995,#b9945f);color:#17120d;font-size:10px;font-weight:750;letter-spacing:.16em;text-transform:uppercase;transition:transform .2s ease,filter .2s ease}
.primary-link:hover{transform:translateY(-2px);filter:brightness(1.08)}
.text-link{color:#d9d0c7;font-size:11px;letter-spacing:.13em;text-transform:uppercase}
.text-link span{color:var(--gold);margin-left:8px}
.hero-note{margin-top:54px;color:#77727a;font-size:9px;letter-spacing:.19em;text-transform:uppercase}
.art-stage{height:520px;position:relative;display:grid;place-items:center;overflow:hidden}
.art-glow{position:absolute;width:390px;height:390px;border-radius:50%;background:radial-gradient(circle,rgba(151,112,190,.26),rgba(151,112,190,.06) 52%,transparent 72%);filter:blur(12px)}
.orbit{position:absolute;border:1px solid rgba(215,183,125,.25);border-radius:50%;transform:rotate(-28deg)}
.orbit.one{width:420px;height:170px}.orbit.two{width:340px;height:500px;transform:rotate(36deg);border-color:rgba(166,140,201,.22)}.orbit.three{width:500px;height:310px;transform:rotate(62deg);border-color:rgba(255,255,255,.09)}
.core-frame{width:min(300px,68vw);height:390px;position:relative;overflow:hidden;border:1px solid rgba(215,183,125,.44);background:linear-gradient(155deg,rgba(112,85,139,.48),rgba(24,23,34,.94) 52%,rgba(10,10,15,.98));box-shadow:0 35px 100px rgba(0,0,0,.48),inset 0 0 55px rgba(214,186,135,.08);clip-path:polygon(0 0,100% 0,100% 88%,88% 100%,0 100%)}
.core-frame:before{content:"";position:absolute;inset:13px;border:1px solid rgba(232,211,174,.19);clip-path:polygon(0 0,100% 0,100% 88%,88% 100%,0 100%)}
.core-light{position:absolute;width:210px;height:260px;left:50%;top:14%;transform:translateX(-50%);border-radius:50%;background:radial-gradient(ellipse,rgba(224,193,143,.29),rgba(155,117,183,.13) 42%,transparent 72%);filter:blur(8px)}
.figure-halo{position:absolute;left:50%;top:19%;transform:translateX(-50%);width:160px;height:190px;border:1px solid rgba(236,214,178,.26);border-radius:50%;box-shadow:0 0 50px rgba(201,167,117,.12)}
.figure-head{position:absolute;left:50%;top:23%;transform:translateX(-50%);width:91px;height:112px;border-radius:48% 48% 43% 43%;background:linear-gradient(110deg,#8b718b,#d0ad91 45%,#4c405c);box-shadow:inset -14px -8px 20px rgba(15,12,23,.5),0 0 35px rgba(218,183,135,.14)}
.figure-head:before{content:"";position:absolute;width:116px;height:94px;left:-13px;top:-17px;border-radius:55% 55% 20% 20%;background:linear-gradient(130deg,#211d2c,#6c5870 55%,#292232);clip-path:polygon(12% 0,88% 0,100% 65%,78% 42%,68% 100%,50% 64%,28% 100%,22% 43%,0 73%)}
.figure-body{position:absolute;left:50%;bottom:-47px;transform:translateX(-50%);width:235px;height:235px;border-radius:48% 48% 0 0;background:linear-gradient(110deg,#201c2b,#62516b 48%,#17151f 82%);clip-path:polygon(36% 0,64% 0,100% 100%,0 100%)}
.figure-body:after{content:"";position:absolute;inset:15px 65px 0;border-left:1px solid rgba(226,200,157,.42);border-right:1px solid rgba(226,200,157,.22);transform:skewY(-8deg)}
.art-caption{position:absolute;right:0;bottom:35px;padding:13px 16px;border-left:1px solid var(--gold);background:rgba(13,12,18,.76);backdrop-filter:blur(12px)}
.art-caption strong{display:block;font-family:var(--serif);font-size:17px;font-weight:400}
.art-caption small{display:block;margin-top:5px;color:#a8a0a2;font-size:8px;letter-spacing:.16em;text-transform:uppercase}
.art-index{position:absolute;left:12px;bottom:47px;color:#8e8790;font-size:9px;letter-spacing:.2em;writing-mode:vertical-rl}
.section-rule{height:1px;background:linear-gradient(90deg,transparent,rgba(215,183,125,.3),transparent)}
.intro{padding:100px 0 92px;text-align:center}
.section-kicker{color:var(--gold);font-size:9px;letter-spacing:.25em;text-transform:uppercase}
.intro h2,.section-heading h2{font-family:var(--serif);font-weight:400;letter-spacing:-.035em}
.intro h2{max-width:760px;margin:22px auto 18px;font-size:clamp(36px,5vw,59px);line-height:1.08}
.intro p{max-width:620px;margin:0 auto;color:var(--muted);font-size:14px;line-height:1.9}
.pillars{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;margin-top:62px;background:rgba(230,216,190,.15);border:1px solid rgba(230,216,190,.15)}
.pillar{min-height:245px;padding:35px 31px;background:var(--ink);text-align:left}
.pillar-number{color:var(--gold);font-family:var(--serif);font-size:17px}
.pillar h3{margin:27px 0 12px;font-family:var(--serif);font-size:25px;font-weight:400}
.pillar p{margin:0;color:#99939a;font-size:12px;line-height:1.85}
.experience{padding:92px 0 112px}
.section-heading{display:flex;justify-content:space-between;align-items:end;gap:30px;margin-bottom:38px}
.section-heading h2{max-width:520px;margin:15px 0 0;font-size:clamp(38px,5vw,58px);line-height:1.04}
.section-heading p{max-width:340px;margin:0;color:var(--muted);font-size:12px;line-height:1.9}
.experience-panel{display:grid;grid-template-columns:1.1fr .9fr;min-height:370px;border:1px solid rgba(230,216,190,.15);background:linear-gradient(120deg,#15131b,#101016)}
.experience-art{position:relative;min-height:370px;overflow:hidden;background:radial-gradient(ellipse at 50% 55%,rgba(112,78,150,.25),transparent 60%),linear-gradient(140deg,#1b1723,#0d0d13)}
.experience-art:before,.experience-art:after{content:"";position:absolute;border:1px solid rgba(215,183,125,.24);border-radius:50%;width:290px;height:290px;left:50%;top:50%;transform:translate(-50%,-50%) rotate(35deg)}
.experience-art:after{width:410px;height:180px;transform:translate(-50%,-50%) rotate(-25deg);border-color:rgba(255,255,255,.12)}
.experience-sigil{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-family:var(--serif);font-size:110px;color:rgba(225,202,164,.78);text-shadow:0 0 60px rgba(185,145,206,.35)}
.experience-copy{padding:48px;align-self:center}
.experience-copy h3{margin:0 0 16px;font-family:var(--serif);font-size:34px;font-weight:400}
.experience-copy p{margin:0;color:var(--muted);font-size:13px;line-height:1.9}
.experience-copy .text-link{display:inline-block;margin-top:28px}
.site-footer{padding:30px 0 38px;border-top:1px solid rgba(255,255,255,.08);display:flex;justify-content:space-between;gap:20px;color:#77717a;font-size:9px;letter-spacing:.12em;text-transform:uppercase}
.footer-mark{color:#c5b18d}
@media(max-width:800px){
.shell{width:min(100% - 36px,620px)}.site-header{height:72px}.nav{gap:15px}.nav a:not(.header-link){display:none}.header-link{padding:10px 12px;font-size:9px}
.hero{grid-template-columns:1fr;gap:12px;padding:70px 0 55px;min-height:auto}.hero h1{font-size:clamp(58px,13vw,82px)}.hero-copy{font-size:14px}.hero-note{margin-top:32px}.art-stage{height:430px;margin-top:4px}.core-frame{height:345px;width:265px}.orbit.one{width:330px}.orbit.two{height:410px}
.intro{padding:76px 0 72px}.pillars{grid-template-columns:1fr;margin-top:42px}.pillar{min-height:190px;padding:27px}.pillar h3{margin-top:17px}
.experience{padding:70px 0 80px}.section-heading{display:block}.section-heading p{margin-top:18px}.experience-panel{grid-template-columns:1fr}.experience-art{min-height:270px}.experience-copy{padding:30px}.site-footer{flex-direction:column}
}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*:before,*:after{transition:none!important;animation:none!important}}
</style>
</head>
<body id="top">
<header class="shell site-header">
  <a class="brand" href="/" aria-label="Virtual Characters Studio home">
    <span class="brand-mark" aria-hidden="true">V</span>
    <span>Virtual Characters<br>Studio</span>
  </a>
  <nav class="nav" aria-label="Main navigation">
    <a href="#universe">The universe</a>
    <a href="#experience">The vision</a>
    <a class="header-link" href="#experience">Discover the studio</a>
  </nav>
</header>
<main>
  <section class="shell hero" aria-labelledby="hero-title">
    <div>
      <div class="eyebrow">A new era of storytelling</div>
      <h1 id="hero-title">Create beyond <em>reality.</em></h1>
      <p class="hero-copy">Enter a creative universe where original virtual characters, cinematic worlds and powerful stories come together in one studio.</p>
      <div class="hero-actions">
        <a class="primary-link" href="#universe">Explore the universe <span aria-hidden="true">↗</span></a>
        <a class="text-link" href="#experience">Discover our vision <span aria-hidden="true">→</span></a>
      </div>
      <p class="hero-note">An independent creative universe in the making</p>
    </div>
    <div class="art-stage" aria-label="Abstract cinematic character artwork preview" role="img">
      <div class="art-glow"></div><div class="orbit one"></div><div class="orbit two"></div><div class="orbit three"></div>
      <div class="core-frame"><div class="core-light"></div><div class="figure-halo"></div><div class="figure-head"></div><div class="figure-body"></div></div>
      <div class="art-index">FIG. 001 — THE BEGINNING</div>
      <div class="art-caption"><strong>Worlds without limits</strong><small>Imagination, given a form</small></div>
    </div>
  </section>
  <div class="section-rule"></div>
  <section class="shell intro" id="universe" aria-labelledby="universe-title">
    <div class="section-kicker">One universe. Infinite possibilities.</div>
    <h2 id="universe-title">A new home for the stories only you can imagine.</h2>
    <p>We are building a connected creative studio for the next generation of digital storytelling — bringing character identity, story creation and visual production into one considered experience.</p>
    <div class="pillars">
      <article class="pillar"><div class="pillar-number">01 / Identity</div><h3>Characters with depth</h3><p>Distinctive personalities, consistent identities and original worlds designed to feel unforgettable.</p></article>
      <article class="pillar"><div class="pillar-number">02 / Story</div><h3>Stories with a pulse</h3><p>From the first spark of an idea to rich narrative experiences made for a global audience.</p></article>
      <article class="pillar"><div class="pillar-number">03 / Creation</div><h3>One connected studio</h3><p>A thoughtful creative environment designed to bring the many stages of production together.</p></article>
    </div>
  </section>
  <div class="section-rule"></div>
  <section class="shell experience" id="experience" aria-labelledby="experience-title">
    <div class="section-heading">
      <div><div class="section-kicker">The studio philosophy</div><h2 id="experience-title">Built for creators. Designed to inspire.</h2></div>
      <p>This is the foundation of a larger creative platform. Every detail is being shaped around quality, clarity and the freedom to create.</p>
    </div>
    <div class="experience-panel">
      <div class="experience-art" role="img" aria-label="Abstract golden studio emblem"><div class="experience-sigil" aria-hidden="true">V</div></div>
      <div class="experience-copy"><h3>Imagination deserves a world of its own.</h3><p>Virtual Characters Studio is being developed as an independent creative ecosystem — where technology supports the vision, and the experience feels as considered as the work it enables.</p><a class="text-link" href="#top">Back to the beginning <span aria-hidden="true">↑</span></a></div>
    </div>
  </section>
</main>
<footer class="shell site-footer"><span class="footer-mark">Virtual Characters Studio</span><span>Original worlds. Limitless stories.</span><span>© 2026 VCS</span></footer>
</body>
</html>`;
}

export function handlePublicHomePageRoute(request) {
  const url = new URL(request.url);
  if (url.pathname !== "/") return null;

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed.", {
      status: 405,
      headers: {
        "Allow": "GET, HEAD",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  }

  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  });

  return new Response(request.method === "HEAD" ? null : renderPublicHomePage(), {
    status: 200,
    headers
  });
}
