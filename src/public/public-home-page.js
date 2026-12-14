function renderPublicHomePage() {
  return \`<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#09090d">
<meta name="description" content="Virtual Characters Studio — enter a cinematic universe of original characters, imagined worlds and limitless stories.">
<title>Virtual Characters Studio — Enter the Imagination</title>
<style>
:root{color-scheme:dark;--ink:#08080d;--paper:#f5efe7;--muted:#aaa2a6;--gold:#d8b77e;--gold-light:#f3dfb5;--violet:#8e72b5;--serif:Georgia,"Times New Roman",serif;--sans:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
*{box-sizing:border-box}
html{scroll-behavior:smooth;background:var(--ink)}
body{margin:0;background:var(--ink);color:var(--paper);font-family:var(--sans);-webkit-font-smoothing:antialiased;overflow-x:hidden}
a{color:inherit;text-decoration:none}
a:focus-visible{outline:2px solid var(--gold-light);outline-offset:5px}
.shell{width:min(1240px,calc(100% - 56px));margin:0 auto}
.site-header{height:88px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(255,255,255,.08);position:relative;z-index:5}
.brand{display:flex;align-items:center;gap:12px;letter-spacing:.16em;text-transform:uppercase;font-size:11px;font-weight:650}
.brand-mark{width:34px;height:34px;border:1px solid rgba(215,183,125,.7);border-radius:50%;display:grid;place-items:center;color:var(--gold);font-family:var(--serif);font-size:20px;letter-spacing:0;box-shadow:0 0 24px rgba(215,183,125,.12)}
.nav{display:flex;align-items:center;gap:34px;color:#c3bdba;font-size:12px;letter-spacing:.04em}
.nav a{transition:color .2s ease}.nav a:hover{color:var(--gold-light)}
.header-link{border:1px solid rgba(215,183,125,.55);padding:12px 17px;color:var(--gold-light);font-size:10px;letter-spacing:.12em;text-transform:uppercase}
.hero-wrap{position:relative;isolation:isolate;background:radial-gradient(ellipse at 72% 38%,rgba(79,54,111,.23),transparent 42%),radial-gradient(ellipse at 8% 75%,rgba(107,71,104,.12),transparent 35%),linear-gradient(180deg,#0b0a11 0%,#09090e 78%,#08080d 100%)}
.hero-wrap:before{content:"";position:absolute;inset:0;z-index:-1;opacity:.5;background-image:radial-gradient(1px 1px at 8% 18%,#f2d9aa 99%,transparent),radial-gradient(1px 1px at 18% 62%,#fff 99%,transparent),radial-gradient(1.5px 1.5px at 42% 24%,#d9c8f4 99%,transparent),radial-gradient(1px 1px at 68% 12%,#fff 99%,transparent),radial-gradient(1px 1px at 87% 46%,#f2d9aa 99%,transparent),radial-gradient(1px 1px at 94% 17%,#fff 99%,transparent),radial-gradient(1px 1px at 53% 72%,#fff 99%,transparent);background-size:310px 260px}
.hero{min-height:700px;display:grid;grid-template-columns:.92fr 1.08fr;align-items:center;gap:16px;padding:70px 0 78px;position:relative}
.hero-copy-block{position:relative;z-index:2}
.eyebrow{display:flex;align-items:center;gap:12px;color:var(--gold);font-size:10px;font-weight:650;letter-spacing:.25em;text-transform:uppercase}
.eyebrow:before{content:"";width:28px;height:1px;background:var(--gold)}
.hero h1{max-width:620px;margin:25px 0 22px;font-family:var(--serif);font-size:clamp(58px,7.2vw,96px);font-weight:400;line-height:.94;letter-spacing:-.06em}
.hero h1 em{color:var(--gold-light);font-weight:400}
.hero-copy{max-width:460px;color:#c0b8ba;font-size:15px;line-height:1.9}
.hero-actions{display:flex;align-items:center;gap:24px;flex-wrap:wrap;margin-top:32px}
.primary-link{display:inline-flex;align-items:center;gap:18px;padding:16px 21px;background:linear-gradient(115deg,#f0d9a8,#b58d59);color:#17120d;font-size:10px;font-weight:750;letter-spacing:.15em;text-transform:uppercase;box-shadow:0 8px 32px rgba(195,153,91,.15);transition:transform .2s ease,filter .2s ease}
.primary-link:hover{transform:translateY(-2px);filter:brightness(1.08)}
.text-link{color:#e1d8cf;font-size:10px;letter-spacing:.13em;text-transform:uppercase}
.text-link span{color:var(--gold);margin-left:8px}
.hero-note{margin-top:40px;color:#817985;font-size:9px;letter-spacing:.19em;text-transform:uppercase}
.hero-scene{height:570px;min-width:0;position:relative;display:grid;place-items:center;overflow:hidden;isolation:isolate}
.scene-stars{position:absolute;inset:0;background-image:radial-gradient(2px 2px at 19% 20%,rgba(255,236,195,.8) 98%,transparent),radial-gradient(1px 1px at 75% 15%,#fff 98%,transparent),radial-gradient(1.5px 1.5px at 82% 52%,rgba(224,199,255,.9) 98%,transparent),radial-gradient(1px 1px at 29% 70%,#fff 98%,transparent),radial-gradient(1px 1px at 58% 34%,#fff 98%,transparent);background-size:270px 230px;opacity:.8}
.moon{position:absolute;width:180px;height:180px;right:16%;top:8%;border-radius:50%;background:radial-gradient(circle at 36% 34%,#f4e4c5 0,#c7a9c7 38%,#655276 69%,rgba(74,57,91,.1) 72%);box-shadow:0 0 45px rgba(198,166,212,.22),0 0 110px rgba(142,114,181,.18);opacity:.86}
.moon:after{content:"";position:absolute;inset:-24px;border:1px solid rgba(227,202,160,.28);border-radius:50%;transform:scaleY(.32) rotate(-22deg)}
.scene-mist{position:absolute;left:4%;right:0;bottom:18%;height:35%;background:radial-gradient(ellipse,rgba(131,99,157,.23),transparent 68%);filter:blur(20px)}
.mountain{position:absolute;bottom:8%;width:120%;height:36%;background:linear-gradient(150deg,#282236,#111019 65%);clip-path:polygon(0 100%,0 66%,13% 40%,23% 67%,39% 15%,54% 66%,68% 32%,82% 68%,94% 43%,100% 63%,100% 100%);opacity:.9}
.mountain.back{bottom:18%;height:28%;background:linear-gradient(145deg,#40314e,#171421 72%);opacity:.52;transform:translateX(-8%) scaleX(1.12)}
.castle{position:absolute;bottom:19%;left:50%;width:270px;height:245px;transform:translateX(-50%);filter:drop-shadow(0 0 26px rgba(185,146,198,.2))}
.castle-wall{position:absolute;left:20%;right:20%;bottom:0;height:55%;background:linear-gradient(90deg,#191725,#594768 48%,#211b2c);clip-path:polygon(0 16%,15% 16%,15% 0,85% 0,85% 16%,100% 16%,100% 100%,0 100%);border-top:1px solid rgba(239,212,170,.45)}
.tower{position:absolute;bottom:35%;width:20%;height:65%;background:linear-gradient(90deg,#211b2d,#806987 48%,#292134);border-top:1px solid rgba(238,211,169,.55)}
.tower:before{content:"";position:absolute;left:-12%;top:-25%;width:124%;height:29%;background:linear-gradient(135deg,#d5b78d,#715b7b 65%);clip-path:polygon(50% 0,100% 100%,0 100%)}
.tower.left{left:17%;height:82%}.tower.right{right:17%;height:76%}.tower.center{left:40%;bottom:45%;width:20%;height:80%;z-index:2}
.castle-door{position:absolute;z-index:3;bottom:0;left:43%;width:14%;height:34%;border:1px solid rgba(244,213,163,.5);border-bottom:0;border-radius:50% 50% 0 0;background:radial-gradient(ellipse at 50% 85%,rgba(243,207,146,.72),rgba(128,89,142,.28) 56%,#15121e 75%);box-shadow:0 0 35px rgba(236,194,130,.22)}
.castle-window{position:absolute;z-index:3;bottom:37%;left:47%;width:6%;height:13%;border-radius:50% 50% 0 0;background:#f2d5a2;box-shadow:0 0 18px #d5a96e}
.floating-island{position:absolute;bottom:7%;left:50%;transform:translateX(-50%);width:390px;height:60px;background:linear-gradient(180deg,#4e3c60,#17131f 70%);clip-path:polygon(0 0,100% 0,82% 35%,67% 100%,31% 84%,18% 34%);opacity:.9}
.floating-island:before{content:"";position:absolute;inset:0 8% auto;height:2px;background:linear-gradient(90deg,transparent,#e3c18d,transparent)}
.scene-orbit{position:absolute;width:460px;height:170px;border:1px solid rgba(218,186,137,.32);border-radius:50%;transform:rotate(-22deg);bottom:18%;left:50%;translate:-50% 0}
.scene-orbit.two{width:510px;height:245px;transform:rotate(57deg);border-color:rgba(174,144,205,.2)}
.scene-label{position:absolute;left:4%;bottom:7%;writing-mode:vertical-rl;color:#b5a8b6;font-size:8px;letter-spacing:.22em;text-transform:uppercase}
.scene-card{position:absolute;right:0;bottom:12%;padding:14px 18px;border:1px solid rgba(218,186,137,.38);background:rgba(12,10,18,.78);backdrop-filter:blur(12px);box-shadow:0 15px 40px rgba(0,0,0,.25)}
.scene-card strong{display:block;font-family:var(--serif);font-size:18px;font-weight:400}
.scene-card small{display:block;margin-top:5px;color:#b0a4b1;font-size:8px;letter-spacing:.16em;text-transform:uppercase}
.section-rule{height:1px;background:linear-gradient(90deg,transparent,rgba(215,183,125,.34),transparent)}
.intro{padding:94px 0 86px;text-align:center}
.section-kicker{color:var(--gold);font-size:9px;letter-spacing:.25em;text-transform:uppercase}
.intro h2,.section-heading h2,.world-card h3{font-family:var(--serif);font-weight:400;letter-spacing:-.035em}
.intro h2{max-width:780px;margin:22px auto 18px;font-size:clamp(36px,5vw,60px);line-height:1.08}
.intro>p{max-width:650px;margin:0 auto;color:var(--muted);font-size:14px;line-height:1.9}
.worlds{padding:24px 0 100px}
.section-heading{display:flex;justify-content:space-between;align-items:end;gap:30px;margin-bottom:35px}
.section-heading h2{max-width:580px;margin:15px 0 0;font-size:clamp(38px,5vw,58px);line-height:1.04}
.section-heading>p{max-width:350px;margin:0;color:var(--muted);font-size:12px;line-height:1.9}
.world-grid{display:grid;grid-template-columns:1.12fr .88fr .88fr;gap:14px}
.world-card{position:relative;min-height:360px;overflow:hidden;border:1px solid rgba(230,216,190,.16);background:#14111c;isolation:isolate}
.world-card:after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,transparent 30%,rgba(7,7,12,.94) 100%)}
.world-art{position:absolute;inset:0;z-index:-2;overflow:hidden}
.world-art.realm{background:radial-gradient(circle at 54% 32%,rgba(215,182,132,.3),transparent 24%),linear-gradient(145deg,#34253f,#13111d 70%)}
.world-art.realm:before{content:"";position:absolute;width:230px;height:230px;left:50%;top:12%;transform:translateX(-50%);border:1px solid rgba(233,205,161,.52);border-radius:50%;box-shadow:0 0 60px rgba(174,135,190,.22),inset 0 0 50px rgba(221,191,151,.1)}
.world-art.realm:after{content:"";position:absolute;left:20%;right:20%;bottom:22%;height:42%;background:linear-gradient(90deg,#1b1726,#786080,#1b1726);clip-path:polygon(0 100%,12% 45%,26% 65%,42% 0,57% 60%,73% 32%,88% 64%,100% 100%)}
.world-art.forge{background:radial-gradient(ellipse at 50% 45%,rgba(211,160,104,.3),transparent 42%),linear-gradient(145deg,#35251f,#141016)}
.world-art.forge:before{content:"";position:absolute;width:150px;height:210px;left:50%;top:15%;transform:translateX(-50%);border:1px solid rgba(231,192,138,.5);border-radius:48% 48% 8% 8%;box-shadow:0 0 55px rgba(222,170,113,.17)}
.world-art.forge:after{content:"✦";position:absolute;left:50%;top:32%;transform:translateX(-50%);font-family:var(--serif);font-size:100px;color:#e0c092;text-shadow:0 0 35px rgba(242,193,125,.5)}
.world-art.story{background:radial-gradient(ellipse at 52% 35%,rgba(127,106,183,.38),transparent 43%),linear-gradient(145deg,#1d2340,#11111b)}
.world-art.story:before{content:"";position:absolute;width:220px;height:220px;left:50%;top:8%;transform:translateX(-50%) rotate(45deg);border:1px solid rgba(186,171,224,.55);box-shadow:0 0 50px rgba(131,113,184,.2)}
.world-art.story:after{content:"";position:absolute;width:130px;height:130px;left:50%;top:20%;transform:translateX(-50%);border-radius:50%;background:radial-gradient(circle at 38% 32%,#f0d9b2,#8e76a6 55%,transparent 72%);opacity:.85}
.world-card-copy{position:absolute;left:25px;right:25px;bottom:25px}
.world-card .world-index{color:var(--gold);font-size:8px;letter-spacing:.2em;text-transform:uppercase}
.world-card h3{margin:9px 0 7px;font-size:29px}
.world-card p{max-width:330px;margin:0;color:#b8afb6;font-size:11px;line-height:1.8}
.pillars{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;margin-top:10px;background:rgba(230,216,190,.15);border:1px solid rgba(230,216,190,.15)}
.pillar{min-height:215px;padding:32px 30px;background:var(--ink);text-align:left}
.pillar-number{color:var(--gold);font-family:var(--serif);font-size:17px}
.pillar h3{margin:22px 0 10px;font-family:var(--serif);font-size:24px;font-weight:400}
.pillar p{margin:0;color:#99939a;font-size:12px;line-height:1.85}
.experience{padding:90px 0 105px}
.experience-panel{display:grid;grid-template-columns:1.1fr .9fr;min-height:340px;border:1px solid rgba(230,216,190,.15);background:linear-gradient(120deg,#17131f,#101016)}
.experience-art{position:relative;min-height:340px;overflow:hidden;background:radial-gradient(ellipse at 50% 55%,rgba(112,78,150,.3),transparent 60%),linear-gradient(140deg,#211a2c,#0d0d13)}
.experience-art:before,.experience-art:after{content:"";position:absolute;border:1px solid rgba(215,183,125,.28);border-radius:50%;width:290px;height:290px;left:50%;top:50%;transform:translate(-50%,-50%) rotate(35deg)}
.experience-art:after{width:410px;height:180px;transform:translate(-50%,-50%) rotate(-25deg);border-color:rgba(255,255,255,.13)}
.experience-sigil{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-family:var(--serif);font-size:120px;color:rgba(225,202,164,.82);text-shadow:0 0 60px rgba(185,145,206,.4)}
.experience-copy{padding:45px;align-self:center}
.experience-copy h3{margin:0 0 16px;font-family:var(--serif);font-size:34px;font-weight:400}
.experience-copy p{margin:0;color:var(--muted);font-size:13px;line-height:1.9}
.experience-copy .text-link{display:inline-block;margin-top:25px}
.site-footer{padding:30px 0 38px;border-top:1px solid rgba(255,255,255,.08);display:flex;justify-content:space-between;gap:20px;color:#77717a;font-size:9px;letter-spacing:.12em;text-transform:uppercase}
.footer-mark{color:#c5b18d}
@media(max-width:800px){
.shell{width:min(100% - 36px,620px)}.site-header{height:72px}.nav{gap:15px}.nav a:not(.header-link){display:none}.header-link{padding:10px 12px;font-size:9px}
.hero{grid-template-columns:1fr;gap:0;padding:58px 0 48px;min-height:auto}.hero h1{font-size:clamp(60px,13vw,84px)}.hero-copy{font-size:14px}.hero-note{margin-top:28px}.hero-scene{height:410px;margin:0 -7px}.moon{width:132px;height:132px;right:13%;top:8%}.castle{transform:translateX(-50%) scale(.82);transform-origin:bottom center;bottom:18%}.floating-island{width:310px;bottom:8%}.scene-orbit{width:350px;height:130px;bottom:20%}.scene-orbit.two{width:390px;height:185px}.scene-card{right:0;bottom:13%;padding:11px 13px}.scene-card strong{font-size:15px}.scene-label{left:2%;bottom:9%}
.intro{padding:72px 0 58px}.worlds{padding:10px 0 72px}.section-heading{display:block}.section-heading>p{margin-top:16px}.world-grid{grid-template-columns:1fr;gap:12px}.world-card{min-height:300px}.world-card:first-child{min-height:350px}.world-art.realm:before{width:200px;height:200px}
.pillars{grid-template-columns:1fr;margin-top:0}.pillar{min-height:170px;padding:25px}.pillar h3{margin-top:14px}
.experience{padding:70px 0 78px}.experience-panel{grid-template-columns:1fr}.experience-art{min-height:250px}.experience-copy{padding:28px}.experience-copy h3{font-size:30px}.site-footer{flex-direction:column}
}
@media(max-width:390px){.hero{padding-top:48px}.hero h1{font-size:58px}.hero-scene{height:365px}.scene-card{right:1px}.world-card{min-height:280px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*:before,*:after{transition:none!important;animation:none!important}}
</style>
</head>
<body id="top">
<header class="shell site-header">
  <a class="brand" href="/" aria-label="Virtual Characters Studio home"><span class="brand-mark" aria-hidden="true">V</span><span>Virtual Characters<br>Studio</span></a>
  <nav class="nav" aria-label="Main navigation"><a href="#universe">The universe</a><a href="#worlds">Explore worlds</a><a class="header-link" href="#experience">Discover the studio</a></nav>
</header>
<main>
<div class="hero-wrap">
  <section class="shell hero" aria-labelledby="hero-title">
    <div class="hero-copy-block">
      <div class="eyebrow">A new era of storytelling</div>
      <h1 id="hero-title">Create beyond <em>reality.</em></h1>
      <p class="hero-copy">Step into a universe of original characters, enchanted worlds and cinematic stories — all imagined in one creative studio.</p>
      <div class="hero-actions"><a class="primary-link" href="#worlds">Enter the universe <span aria-hidden="true">↗</span></a><a class="text-link" href="#experience">Discover our vision <span aria-hidden="true">→</span></a></div>
      <p class="hero-note">An independent creative universe in the making</p>
    </div>
    <div class="hero-scene" role="img" aria-label="A moonlit fantasy castle rising above a misty floating island beneath a field of stars">
      <div class="scene-stars"></div><div class="moon"></div><div class="scene-mist"></div><div class="mountain back"></div><div class="mountain"></div>
      <div class="castle"><div class="castle-wall"></div><div class="tower left"></div><div class="tower right"></div><div class="tower center"></div><div class="castle-window"></div><div class="castle-door"></div></div>
      <div class="floating-island"></div><div class="scene-orbit"></div><div class="scene-orbit two"></div><div class="scene-label">FIG. 001 — THE FIRST REALM</div>
      <div class="scene-card"><strong>Worlds without limits</strong><small>Imagination, given a form</small></div>
    </div>
  </section>
</div>
<div class="section-rule"></div>
<section class="shell intro" id="universe" aria-labelledby="universe-title">
  <div class="section-kicker">One universe. Infinite possibilities.</div>
  <h2 id="universe-title">A new home for the stories only you can imagine.</h2>
  <p>We are building a connected creative studio for the next generation of digital storytelling — bringing character identity, story creation and visual production into one considered experience.</p>
</section>
<section class="shell worlds" id="worlds" aria-labelledby="worlds-title">
  <div class="section-heading"><div><div class="section-kicker">Beyond the familiar</div><h2 id="worlds-title">Explore the worlds waiting to be imagined.</h2></div><p>Every great story begins somewhere. Discover the creative realms that will shape the future of your characters and stories.</p></div>
  <div class="world-grid">
    <article class="world-card"><div class="world-art realm" aria-hidden="true"></div><div class="world-card-copy"><div class="world-index">01 / The realms</div><h3>Worlds of wonder</h3><p>Build places filled with mystery, atmosphere and possibility.</p></div></article>
    <article class="world-card"><div class="world-art forge" aria-hidden="true"></div><div class="world-card-copy"><div class="world-index">02 / The characters</div><h3>Icons in the making</h3><p>Give original characters an identity, a presence and a story.</p></div></article>
    <article class="world-card"><div class="world-art story" aria-hidden="true"></div><div class="world-card-copy"><div class="world-index">03 / The stories</div><h3>Stories beyond limits</h3><p>Turn a spark of imagination into a cinematic journey.</p></div></article>
  </div>
</section>
<div class="section-rule"></div>
<section class="shell intro" aria-labelledby="pillars-title">
  <div class="section-kicker">The creative foundation</div><h2 id="pillars-title">A universe built around creation.</h2>
  <div class="pillars">
    <article class="pillar"><div class="pillar-number">01 / Identity</div><h3>Characters with depth</h3><p>Distinctive personalities, consistent identities and original worlds designed to feel unforgettable.</p></article>
    <article class="pillar"><div class="pillar-number">02 / Story</div><h3>Stories with a pulse</h3><p>From the first spark of an idea to rich narrative experiences made for a global audience.</p></article>
    <article class="pillar"><div class="pillar-number">03 / Creation</div><h3>One connected studio</h3><p>A thoughtful creative environment designed to bring the many stages of production together.</p></article>
  </div>
</section>
<div class="section-rule"></div>
<section class="shell experience" id="experience" aria-labelledby="experience-title">
  <div class="section-heading"><div><div class="section-kicker">The studio philosophy</div><h2 id="experience-title">Built for creators. Designed to inspire.</h2></div><p>This is the foundation of a larger creative platform. Every detail is being shaped around quality, clarity and the freedom to create.</p></div>
  <div class="experience-panel"><div class="experience-art" role="img" aria-label="Abstract golden studio emblem"><div class="experience-sigil" aria-hidden="true">V</div></div><div class="experience-copy"><h3>Imagination deserves a world of its own.</h3><p>Virtual Characters Studio is being developed as an independent creative ecosystem — where technology supports the vision, and the experience feels as considered as the work it enables.</p><a class="text-link" href="#top">Back to the beginning <span aria-hidden="true">↑</span></a></div></div>
</section>
</main>
<footer class="shell site-footer"><span class="footer-mark">Virtual Characters Studio</span><span>Original worlds. Limitless stories.</span><span>© 2026 VCS</span></footer>
</body>
</html>\`;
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