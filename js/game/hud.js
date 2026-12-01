// All game UI: start dialog, lobby, in-game HUD, scoreboard, settings, minimap and phone buttons.
// Injected on first use so the map page stays light until someone presses Play.

const CSS = `
.gm-modal{position:fixed;inset:0;display:flex;overflow:auto;background:rgba(0,0,0,.5);padding:16px;z-index:30;overscroll-behavior:contain}
.gm-card{background:var(--panel);border:1px solid var(--line);border-radius:18px;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 8px 30px rgba(0,0,0,.25)}
.gm-start{position:relative;margin:auto;width:min(420px,100%);padding:22px;display:flex;flex-direction:column;gap:12px}
.gm-start h2{margin:0}.gm-start p{margin:0}
.gm-field{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--muted)}
.gm-start input,.gm-set input[type=text]{height:44px;padding:0 14px;border-radius:12px;border:1px solid var(--line);background:rgba(255,255,255,.06);font-size:16px}
.gm-start input:focus{outline:2px solid var(--accent)}
.gm-or{text-align:center;font-size:12px;color:var(--muted)}
.gm-join{display:flex;gap:8px}.gm-join input{flex:1;min-width:0;text-transform:uppercase;letter-spacing:.2em}
.gm-start .pill,.gm-lobby .pill,.gm-set .pill{height:42px;padding:0 16px}
.gm-big-btn{font-weight:700;font-size:16px}
.gm-x{position:absolute;top:10px;right:10px}
.gm-lobby{position:fixed;top:72px;right:14px;width:320px;max-height:calc(100vh - 150px);overflow:auto;padding:14px;display:flex;flex-direction:column;gap:10px;z-index:6}
.gm-lobby p{margin:0}
.gm-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.gm-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.gm-code{font-size:26px;font-weight:700;letter-spacing:.18em;color:var(--accent)}
.gm-players{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:5px;font-size:14px}
.gm-players li{display:flex;align-items:center;gap:8px}
.gm-dot{width:10px;height:10px;border-radius:50%;flex:none;display:inline-block}
.gm-team{font-size:11px;font-weight:700;padding:1px 7px;border-radius:99px}
.gm-team.r{background:#e5483b33;color:#ff8a80}.gm-team.b{background:#3b82f633;color:#8ab4ff}
.gm-modes{display:grid;grid-template-columns:1fr 1fr;gap:6px}.gm-modes .pill{height:38px;padding:0 10px;font-size:13px}
.gm-lobby .pill:disabled{opacity:.5;cursor:default}
.gm-tag{font-size:10px;font-weight:700;padding:1px 6px;border-radius:99px;background:rgba(255,255,255,.1);color:var(--muted);letter-spacing:.05em}
.gm-bots{gap:6px}.gm-bots .gm-step{width:38px;padding:0!important;font-size:20px;line-height:1}
.gm-bots b{min-width:22px;text-align:center;font-variant-numeric:tabular-nums}
.gm-sel{margin-left:auto;height:38px;padding:0 10px;border-radius:12px;border:1px solid var(--line);background:rgba(255,255,255,.06);color:inherit;font-size:14px}
.gm-sel option{color:#111;background:#fff}
.gm-muted{color:var(--muted);font-size:12px;margin:0}
.gm-top{position:fixed;top:12px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:6px 14px;font-weight:700;font-size:18px;font-variant-numeric:tabular-nums;z-index:5}
.gm-ts{display:flex;gap:6px;font-size:16px}.gm-ts b{padding:0 8px;border-radius:8px}.gm-ts .r{background:#e5483b}.gm-ts .b{background:#3b82f6}
.gm-feed{position:fixed;top:72px;right:14px;display:flex;flex-direction:column;align-items:flex-end;gap:4px;pointer-events:none;z-index:5}
.gm-feed div{background:var(--panel);padding:5px 12px;border-radius:10px;font-size:13px}
.gm-big{position:fixed;top:28%;left:50%;transform:translateX(-50%);max-width:calc(100vw - 32px);padding:12px 22px;border-radius:16px;background:rgba(18,26,38,.85);font-size:22px;font-weight:700;text-align:center;pointer-events:none;z-index:7}
.gm-mini{position:fixed;top:62px;left:14px;width:150px;height:150px;border-radius:14px;overflow:hidden;z-index:5;border:1px solid var(--line);background:#121a26}
.gm-mini canvas{width:100%;height:100%;display:block}
.gm-left{position:fixed;left:14px;bottom:18px;width:230px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;z-index:5}
.gm-bar{height:9px;border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden}
.gm-bar i{display:block;height:100%;width:100%;transition:width .2s,background .2s}
.gm-bar.st{height:5px}.gm-bar.st i{background:#f2c062;transition:none}
.gm-hp-row{display:flex;justify-content:space-between;font-size:13px;font-weight:600}
.gm-right{position:fixed;right:14px;bottom:18px;padding:10px 14px;text-align:right;z-index:5;min-width:170px}
.gm-ammo{font-size:30px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1}.gm-ammo small{font-size:15px;color:var(--muted);font-weight:500}
.gm-wname{font-size:13px;color:var(--muted)}
.gm-slots{display:flex;gap:4px;justify-content:flex-end;margin-top:6px}
.gm-slots span{font-size:11px;padding:2px 6px;border-radius:6px;background:rgba(255,255,255,.08);color:var(--muted)}
.gm-slots span.on{background:var(--accent);color:var(--accent-ink);font-weight:700}
.gm-cross{position:fixed;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:4}
.gm-cross i{position:absolute;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.45)}
.gm-cross .t,.gm-cross .b{width:2px;height:8px;left:-1px}.gm-cross .l,.gm-cross .r{height:2px;width:8px;top:-1px}
.gm-cross .d{width:3px;height:3px;left:-1.5px;top:-1.5px;border-radius:50%}
.gm-hit{position:fixed;left:50%;top:50%;width:30px;height:30px;margin:-15px 0 0 -15px;pointer-events:none;opacity:0;z-index:4;
 background:linear-gradient(45deg,transparent 46%,#fff 46%,#fff 54%,transparent 54%),linear-gradient(-45deg,transparent 46%,#fff 46%,#fff 54%,transparent 54%);
 -webkit-mask:radial-gradient(circle,transparent 6px,#000 7px);mask:radial-gradient(circle,transparent 6px,#000 7px)}
.gm-hit.on{animation:gmhit .3s ease-out}.gm-hit.head{filter:sepia(1) saturate(9) hue-rotate(-50deg)}.gm-hit.kill{filter:sepia(1) saturate(12) hue-rotate(-30deg);animation-duration:.6s}
@keyframes gmhit{from{opacity:1;transform:scale(1.35)}to{opacity:0;transform:scale(1)}}
.gm-dmg{position:fixed;inset:0;pointer-events:none;z-index:3}
.gm-arc{position:absolute;left:50%;top:50%;width:240px;height:240px;margin:-120px 0 0 -120px;border-radius:50%;border-top:6px solid rgba(255,50,40,.85);filter:blur(1px);opacity:0;transition:opacity .6s}
.gm-vig{position:absolute;inset:0;box-shadow:inset 0 0 140px 40px rgba(200,20,20,.6);opacity:0;transition:opacity .4s}
.gm-scope{position:fixed;inset:0;pointer-events:none;z-index:3;background:radial-gradient(circle at 50% 50%,transparent 0,transparent min(36vh,36vw),#000 calc(min(36vh,36vw) + 2px))}
.gm-scope:before,.gm-scope:after{content:"";position:absolute;background:#000}
.gm-scope:before{left:50%;top:14%;bottom:14%;width:2px;margin-left:-1px}.gm-scope:after{top:50%;left:20%;right:20%;height:2px;margin-top:-1px}
.gm-radar{position:fixed;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:4;transition:opacity .5s}
.gm-radar i{position:absolute;left:-14px;top:-150px;width:0;height:0;border-left:14px solid transparent;border-right:14px solid transparent;border-bottom:26px solid #f2c062;filter:drop-shadow(0 0 6px #f2c062)}
.gm-flagst{position:fixed;top:62px;left:50%;transform:translateX(-50%);padding:6px 14px;font-size:13px;font-weight:600;z-index:5}
.gm-board{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(520px,calc(100vw - 32px));padding:16px;z-index:8}
.gm-board table{width:100%;border-collapse:collapse;font-size:14px}.gm-board th{color:var(--muted);font-weight:500;text-align:right;padding:4px 8px}
.gm-board td{padding:6px 8px;text-align:right;border-top:1px solid var(--line)}.gm-board td:first-child,.gm-board th:first-child{text-align:left}
.gm-board tr.me td{color:var(--accent)}
.gm-set{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(380px,calc(100vw - 32px));padding:18px;z-index:31;display:flex;flex-direction:column;gap:10px}
.gm-set h3{margin:0}.gm-set label{display:grid;grid-template-columns:120px 1fr 40px;align-items:center;gap:8px;font-size:13px}
.gm-set label.ck{grid-template-columns:auto 1fr}
.gm-set output{text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}
.gm-tools{position:fixed;top:12px;left:14px;display:flex;gap:8px;z-index:6}
.gm-tools .pill{height:42px;padding:0 14px;font-weight:600}
.gm-aim{position:fixed;top:60%;left:50%;transform:translateX(-50%);padding:8px 14px;font-size:13px;color:var(--muted);pointer-events:none;z-index:4}
.gm-blind{position:fixed;inset:0;display:grid;place-items:center;text-align:center;background:rgba(8,12,18,.95);z-index:9}
.gm-blind p{margin:4px 0;font-size:18px}.gm-blind b{font-size:96px;color:var(--accent);font-variant-numeric:tabular-nums}
.gm-down{position:fixed;inset:0;pointer-events:none;z-index:3;background:radial-gradient(circle,transparent 30%,rgba(0,0,0,.65));}
.gm-tb{position:fixed;z-index:6;border-radius:50%;border:2px solid rgba(255,255,255,.4);background:rgba(22,30,44,.6);color:#fff;font-weight:700;font-size:12px;
 touch-action:none;user-select:none;-webkit-user-select:none;display:grid;place-items:center;backdrop-filter:blur(6px)}
.gm-tb:active,.gm-tb.on{background:rgba(242,192,98,.85);color:#1d1a12}
.gm-fire{right:22px;bottom:110px;width:92px;height:92px;background:rgba(229,72,59,.85);font-size:15px}
.gm-adsb{right:128px;bottom:150px;width:60px;height:60px}
.gm-rl{right:128px;bottom:80px;width:52px;height:52px}
.gm-jp{right:30px;bottom:212px;width:56px;height:56px}
.gm-cr{right:96px;bottom:222px;width:52px;height:52px}
.gm-sw{right:22px;bottom:24px;width:72px;height:44px;border-radius:14px}
.gm-tt{right:100px;bottom:24px;width:72px;height:44px;border-radius:14px}
.gm-sb{right:14px;top:60px;width:auto;height:36px;padding:0 12px;border-radius:12px;font-size:12px}
.gm-use{position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:6;display:flex;align-items:center;gap:10px;padding:10px 18px;font:600 15px system-ui,sans-serif;color:#fff;border:2px solid #3fe0a0;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none;animation:gmUse 1.2s ease-in-out infinite}
.gm-use kbd{display:inline-grid;place-items:center;min-width:28px;height:28px;border-radius:6px;background:#3fe0a0;color:#0b1a14;font:700 15px system-ui,sans-serif}
.gm-use .gm-hand{display:none;font-size:20px}
body.gm-touch .gm-use{bottom:auto;top:58%;padding:14px 20px;font-size:16px}body.gm-touch .gm-use kbd{display:none}body.gm-touch .gm-use .gm-hand{display:inline}
@keyframes gmUse{50%{box-shadow:0 0 0 6px rgba(63,224,160,.25)}}
body.gaming .crosshair,body.gaming .walkexit,body.gaming .info,body.gaming .walkhint,body.gaming #labels{display:none!important}
body.gaming:not(.gm-touch) .joystick{display:none}
/* lobby fold: tap the code row to collapse the lobby and see / fight */
.gm-fold{display:flex;flex-direction:column;gap:10px}
.gm-fold>summary{list-style:none;cursor:pointer;-webkit-user-select:none;user-select:none}
.gm-fold>summary::-webkit-details-marker{display:none}
.gm-chev{flex:none;width:28px;height:28px;display:grid;place-items:center;border-radius:8px;background:rgba(255,255,255,.07);color:var(--muted);font-size:13px;transition:transform .2s}
.gm-fold:not([open]) .gm-chev{transform:rotate(180deg)}
.gm-fold:not([open])>summary .gm-muted{display:none}
.gm-body{display:flex;flex-direction:column;gap:10px}
.gm-rotate{display:none}
.gm-head #gmCopy{margin-left:auto}
@media (max-width:720px){.gm-lobby{top:auto;bottom:12px;left:12px;right:12px;width:auto;max-height:55vh}.gm-big{font-size:18px}}
/* ---------- phones / tablets (touch) ---------- */
#gmRoot{--sl:env(safe-area-inset-left,0px);--sr:env(safe-area-inset-right,0px);--st:env(safe-area-inset-top,0px);--sb:env(safe-area-inset-bottom,0px)}
body.gm-touch #gmHud,body.gm-touch .gm-lobby summary{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
body.gm-touch .gm-tb{background:rgba(22,30,44,.42);border-color:rgba(255,255,255,.35);-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;padding:0;line-height:1}
body.gm-touch .gm-fire{background:rgba(229,72,59,.62);border-color:rgba(255,255,255,.5)}
body.gm-touch .gm-tb:active,body.gm-touch .gm-tb.on{background:rgba(242,192,98,.85);color:#1d1a12}
body.gm-touch .gm-use{-webkit-touch-callout:none}
body.gm-touch .gm-lobby{z-index:7;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
body.gm-touch .gm-board,body.gm-touch .gm-set{max-height:calc(100vh - 24px);overflow:auto}
/* portrait (secondary) */
body.gm-touch .gm-right{right:auto;left:calc(16px + var(--sl));bottom:calc(170px + var(--sb));transform:none;text-align:left;padding:6px 12px;min-width:0}
body.gm-touch .gm-ammo{font-size:22px}body.gm-touch .gm-slots{display:none}
body.gm-touch .gm-left{right:auto;top:auto;left:calc(16px + var(--sl));bottom:calc(228px + var(--sb));transform:none;width:150px;padding:6px 10px;margin:0}
body.gm-touch .gm-top{font-size:14px;padding:4px 10px;gap:8px;top:calc(12px + var(--st))}
body.gm-touch .gm-ts{font-size:13px}
body.gm-touch .gm-tools{top:calc(12px + var(--st));left:calc(12px + var(--sl));gap:6px}
body.gm-touch .gm-tools .pill{height:36px;padding:0 11px;font-size:13px}
body.gm-touch .gm-mini{width:96px;height:96px;top:calc(56px + var(--st));left:calc(12px + var(--sl))}
body.gm-touch .gm-sb{top:calc(12px + var(--st));right:calc(12px + var(--sr));height:36px}
body.gm-touch .gm-flagst{top:calc(52px + var(--st));max-width:40vw;text-align:center;font-size:12px}
body.gm-touch .gm-feed{top:calc(56px + var(--st));right:calc(12px + var(--sr));max-width:52vw}
body.gm-touch:has(#gmFlagSt:not([hidden])) .gm-feed{top:calc(92px + var(--st))}
body.gm-touch .gm-feed div{font-size:12px}
body.gm-touch .gm-sw,body.gm-touch .gm-tt{height:48px}
body.gm-touch .gm-lobby{top:calc(160px + var(--st));bottom:auto;left:calc(10px + var(--sl));right:calc(10px + var(--sr));width:auto;max-height:max(150px,calc(100vh - 500px - var(--st)));padding:12px}
body.gm-touch .gm-lobby .pill{height:38px}
@media (orientation:portrait){
 body.gm-touch.gaming .gm-rotate{display:flex;position:fixed;left:50%;top:34%;transform:translateX(-50%);z-index:9;align-items:center;gap:10px;padding:10px 16px;border-radius:14px;
  background:rgba(18,26,38,.88);border:1px solid var(--line);font-size:14px;font-weight:600;white-space:nowrap;pointer-events:none;animation:gmRot 7s ease forwards}
 .gm-rotate i{font-style:normal;font-size:22px;display:inline-block;animation:gmRotI 1.4s ease-in-out 3}
}
@keyframes gmRot{0%{opacity:0;transform:translate(-50%,8px)}8%,80%{opacity:1;transform:translate(-50%,0)}100%{opacity:0;visibility:hidden}}
@keyframes gmRotI{50%{transform:rotate(-90deg)}}
/* landscape phone: the main way to play */
@media (orientation:landscape) and (max-height:500px){
 body.gm-touch .gm-tools{top:calc(8px + var(--st));left:calc(10px + var(--sl));gap:6px}
 body.gm-touch .gm-tools .pill{height:34px;padding:0 12px;font-size:13px}
 body.gm-touch .gm-mini{top:calc(48px + var(--st));left:calc(10px + var(--sl));width:84px;height:84px;border-radius:12px;opacity:.92}
 body.gm-touch .gm-top{top:calc(6px + var(--st));font-size:14px;padding:3px 12px;gap:8px}
 body.gm-touch .gm-ts{font-size:13px}
 body.gm-touch .gm-flagst{top:calc(38px + var(--st));font-size:11px;padding:3px 10px;max-width:44vw;text-align:center}
 body.gm-touch .gm-sb{top:calc(8px + var(--st));right:calc(10px + var(--sr));height:34px;width:auto}
 body.gm-touch .gm-feed{top:calc(48px + var(--st));right:calc(10px + var(--sr));max-width:34vw}
 body.gm-touch .gm-feed div{font-size:11px;padding:3px 9px}
 body.gm-touch .gm-feed div:nth-child(n+4){display:none}
}
@media (orientation:landscape) and (max-height:340px){
 body.gm-touch .gm-feed div:nth-child(n+3){display:none}
 body.gm-touch .gm-mini{width:72px;height:72px}
}
@media (orientation:landscape) and (max-height:500px){
 body.gm-touch .gm-big{top:22%;font-size:17px;padding:8px 16px}
 body.gm-touch .gm-left{top:auto;bottom:calc(8px + var(--sb));left:50%;transform:translateX(calc(-100% - 4px));width:140px;margin:0;padding:5px 9px;gap:4px}
 body.gm-touch .gm-hp-row{font-size:12px}
 body.gm-touch .gm-right{bottom:calc(8px + var(--sb));left:50%;right:auto;transform:translateX(4px);padding:4px 10px;text-align:left}
 body.gm-touch .gm-wname{font-size:11px}body.gm-touch .gm-ammo{font-size:18px}body.gm-touch .gm-ammo small{font-size:12px}
 body.gm-touch .gm-use{top:auto;left:44%;bottom:calc(64px + var(--sb));padding:7px 13px;font-size:13.5px;gap:8px}body.gm-touch .gm-use .gm-hand{font-size:17px}
 /* thumb cluster around FIRE */
 body.gm-touch .gm-fire{right:calc(22px + var(--sr));bottom:calc(40px + var(--sb));width:84px;height:84px;font-size:14px}
 body.gm-touch .gm-adsb{right:calc(116px + var(--sr));bottom:calc(92px + var(--sb));width:54px;height:54px}
 body.gm-touch .gm-rl{right:calc(118px + var(--sr));bottom:calc(24px + var(--sb));width:50px;height:50px}
 body.gm-touch .gm-jp{right:calc(34px + var(--sr));bottom:calc(136px + var(--sb));width:58px;height:58px}
 body.gm-touch .gm-cr{right:calc(102px + var(--sr));bottom:calc(158px + var(--sb));width:50px;height:50px}
 body.gm-touch .gm-sw{right:calc(180px + var(--sr));bottom:calc(16px + var(--sb));width:62px;height:48px}
 body.gm-touch .gm-tt{right:calc(180px + var(--sr));bottom:calc(72px + var(--sb));width:62px;height:48px}
 /* lobby = slim right-hand panel, scrollable, collapsible */
 body.gm-touch .gm-lobby{top:calc(8px + var(--st));right:calc(8px + var(--sr));bottom:auto;left:auto;width:min(290px,40vw);max-height:calc(100vh - 16px - var(--st) - var(--sb));padding:10px 12px;gap:8px}
 body.gm-touch .gm-lobby:has(.gm-fold:not([open])){width:auto}
 body.gm-touch .gm-fold,body.gm-touch .gm-body{gap:7px}
 body.gm-touch .gm-code{font-size:20px;letter-spacing:.14em}
 body.gm-touch .gm-lobby .pill{height:34px;padding:0 12px;font-size:12.5px}
 body.gm-touch .gm-modes{gap:5px}body.gm-touch .gm-modes .pill{height:32px;padding:0 6px;font-size:12px}
 body.gm-touch .gm-players{font-size:13px;gap:3px}
 body.gm-touch .gm-lobby .gm-muted{font-size:11px}
 /* while the lobby panel is open, slide the controls left of it */
 body.gm-touch:has(#gmLobby:not([hidden]) .gm-fold[open]) .gm-tb,
 body.gm-touch:has(#gmLobby:not([hidden]) .gm-fold[open]) .gm-feed{margin-right:calc(min(290px,40vw) + 8px)}
 body.gm-touch:has(#gmLobby:not([hidden]) .gm-fold[open]) .gm-right{bottom:auto;top:calc(40px + var(--st));transform:translateX(-50%)}
 body.gm-touch:has(#gmLobby:not([hidden])) .gm-sb{display:none}
 body.gm-touch:has(#gmLobby:not([hidden]) .gm-fold:not([open])) .gm-feed{top:calc(72px + var(--st))}
 /* start dialog fits a 360px-tall screen */
 .gm-modal{padding:8px}
 .gm-start{padding:14px 18px;gap:7px;width:min(460px,100%)}
 .gm-start h2{font-size:18px}.gm-start p.gm-muted{font-size:12px!important}
 .gm-start input{height:38px}.gm-start .pill{height:38px}
 .gm-set{padding:12px 16px;gap:6px}
}
`;

const HTML = `
<section id="gmStart" class="gm-modal" hidden><div class="gm-card gm-start">
  <button class="iconbtn gm-x" id="gmClose" aria-label="Close">×</button>
  <h2>Play</h2>
  <p class="gm-muted" style="font-size:13px">Solo against bots, or with any number of friends, each in their own browser. Shootout, Team Deathmatch, Capture the Flag, Hide &amp; Seek or Survival waves.</p>
  <label class="gm-field">Your name<input id="gmName" maxlength="14" placeholder="e.g. Aayush" autocomplete="nickname" /></label>
  <button class="pill accent gm-big-btn" id="gmSolo">Play solo vs bots</button>
  <div class="gm-or">or play with friends</div>
  <button class="pill gm-big-btn" id="gmCreate">Create a room</button>
  <div class="gm-or">or join a friend</div>
  <div class="gm-join"><input id="gmCode" maxlength="5" placeholder="Room code" autocomplete="off" autocapitalize="characters" /><button class="pill" id="gmJoin">Join</button></div>
  <p class="gm-muted" id="gmStatus"></p>
</div></section>

<section id="gmLobby" class="gm-card gm-lobby" hidden><details class="gm-fold" open>
  <summary class="gm-head"><div><span class="gm-muted" id="gmRoomL">ROOM CODE</span><div class="gm-code" id="gmRoom"></div></div><button class="pill" id="gmCopy">Copy invite link</button><span class="gm-chev" aria-hidden="true">▲</span></summary>
  <div class="gm-body">
  <ul class="gm-players" id="gmPlayers"></ul>
  <div class="gm-modes" id="gmModes">
    <button class="pill" data-mode="dm">Shootout</button><button class="pill" data-mode="tdm">Team Deathmatch</button>
    <button class="pill" data-mode="ctf">Capture the Flag</button><button class="pill" data-mode="hs">Hide &amp; Seek</button>
    <button class="pill" data-mode="sv" style="grid-column:1/-1">Survival</button>
  </div>
  <div class="gm-row gm-bots" id="gmBotRow" hidden><span class="gm-muted">Bots</span><button class="pill gm-step" id="gmBotMinus" aria-label="Fewer bots">−</button><b id="gmBotN">0</b><button class="pill gm-step" id="gmBotPlus" aria-label="More bots">+</button>
    <select class="gm-sel" id="gmDiff" aria-label="Bot difficulty"><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option><option value="insane">Insane</option></select></div>
  <p class="gm-muted" id="gmModeInfo"></p>
  <div class="gm-row"><button class="pill accent" id="gmStartBtn">Start game</button><button class="pill" id="gmLeave">Leave</button></div>
  <p class="gm-muted" id="gmWait"></p>
  <p class="gm-muted" id="gmKeys"></p>
  </div>
</details></section>
<div class="gm-rotate" id="gmRotate" aria-hidden="true"><i>📱</i>Turn your phone sideways for the best game</div>

<div id="gmHud" hidden>
  <div class="gm-tools"><button class="gm-card pill" id="gmLeave2">Leave</button><button class="gm-card pill" id="gmSetBtn" aria-label="Settings">⚙</button></div>
  <div class="gm-card gm-top"><span id="gmTimer">Lobby</span><span class="gm-ts" id="gmTS" hidden><b class="r" id="gmTR">0</b><b class="b" id="gmTB">0</b></span></div>
  <div class="gm-card gm-flagst" id="gmFlagSt" hidden></div>
  <div class="gm-mini"><canvas id="gmMini" width="300" height="300"></canvas></div>
  <div class="gm-feed" id="gmFeed"></div>
  <div class="gm-big" id="gmBig" hidden></div>
  <div class="gm-cross" id="gmCross"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="d"></i></div>
  <div class="gm-hit" id="gmHit"></div>
  <div class="gm-dmg"><div class="gm-vig" id="gmVig"></div><div class="gm-arc" id="gmArc"></div></div>
  <div class="gm-scope" id="gmScope" hidden></div>
  <div class="gm-radar" id="gmRadar" style="opacity:0"><i></i></div>
  <div class="gm-down" id="gmDown" hidden></div>
  <div class="gm-card gm-left" id="gmLeft" hidden>
    <div class="gm-hp-row"><span id="gmHpT">100</span><span id="gmRole"></span></div>
    <div class="gm-bar"><i id="gmHp"></i></div>
    <div class="gm-bar st"><i id="gmSt"></i></div>
  </div>
  <div class="gm-card gm-right" id="gmRight">
    <div class="gm-wname" id="gmWName">Rifle</div>
    <div class="gm-ammo" id="gmAmmo">30 <small>/ 120</small></div>
    <div class="gm-slots" id="gmSlots"></div>
  </div>
  <div class="gm-card gm-aim" id="gmAim" hidden>Click the map to aim with your mouse</div>
  <button class="gm-tb gm-fire" id="gmFire" hidden>FIRE</button>
  <button class="gm-tb gm-adsb" id="gmAds" hidden>AIM</button>
  <button class="gm-tb gm-rl" id="gmRl" hidden>R</button>
  <button class="gm-tb gm-jp" id="gmJp" hidden>JUMP</button>
  <button class="gm-tb gm-cr" id="gmCr" hidden>DUCK</button>
  <button class="gm-tb gm-sw" id="gmSw" hidden>SWAP</button>
  <button class="gm-tb gm-tt" id="gmTt" hidden>TAUNT</button>
  <button class="gm-tb gm-sb" id="gmSb" hidden>Scores</button>
  <button class="gm-card gm-use" id="gmUse" hidden><kbd>E</kbd><span class="gm-hand">✋</span><span id="gmUseT"></span></button>
</div>
<div class="gm-card gm-board" id="gmBoard" hidden></div>
<div class="gm-card gm-set" id="gmSet" hidden>
  <h3>Settings</h3>
  <label>Look speed<input type="range" id="gsSens" min="0.3" max="2.5" step="0.05" /><output id="goSens"></output></label>
  <label>Field of view<input type="range" id="gsFov" min="60" max="95" step="1" /><output id="goFov"></output></label>
  <label>Master volume<input type="range" id="gsMaster" min="0" max="1" step="0.05" /><output id="goMaster"></output></label>
  <label>Music<input type="range" id="gsMusic" min="0" max="1" step="0.05" /><output id="goMusic"></output></label>
  <label>Effects<input type="range" id="gsSfx" min="0" max="1" step="0.05" /><output id="goSfx"></output></label>
  <label class="ck"><input type="checkbox" id="gsInv" /> Invert look up / down</label>
  <label class="ck"><input type="checkbox" id="gsLow" /> Low graphics (fewer effects)</label>
  <div class="gm-row"><button class="pill accent" id="gsDone">Done</button></div>
</div>
<div id="gmBlind" class="gm-blind" hidden><div><p>You're the seeker</p><b id="gmBlindT">30</b><p class="gm-muted" style="font-size:15px">Everyone else is hiding…</p></div></div>
`;

const BASE_COLORS = ["#e5483b", "#3b82f6", "#22c55e", "#f5b800", "#a855f7", "#f97316", "#ec4899", "#06b6d4"];
/** Player colours by slot: 8 fixed ones, then evenly spread hues for any number of players. */
export const COLORS = new Proxy(BASE_COLORS, { get: (t, k) => (typeof k === "string" && /^\d+$/.test(k) && +k >= t.length ? `hsl(${(+k * 137.5) % 360} 70% 55%)` : t[k]) });
export const TEAM_COLORS = { r: "#e5483b", b: "#3b82f6" };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function createHUD() {
  if (!document.getElementById("gmStyle")) {
    const st = document.createElement("style"); st.id = "gmStyle"; st.textContent = CSS; document.head.append(st);
    const wrap = document.createElement("div"); wrap.id = "gmRoot"; wrap.innerHTML = HTML; document.body.append(wrap);
  }
  const $ = (id) => document.getElementById(id);
  let bigT = 0, arcT = 0, radarT = 0;

  const api = {
    $,
    big(text, ms = 2200) { const el = $("gmBig"); el.textContent = text; el.hidden = false; clearTimeout(bigT); bigT = setTimeout(() => (el.hidden = true), ms); },
    feed(text) {
      const f = $("gmFeed"), li = document.createElement("div");
      li.textContent = text; f.prepend(li);
      setTimeout(() => li.remove(), 6000);
      while (f.children.length > 4) f.lastChild.remove();
    },
    hit(kind = "") { const el = $("gmHit"); el.className = "gm-hit"; void el.offsetWidth; el.className = "gm-hit on " + kind; },
    /** angle: direction of the attacker relative to where you look (radians, 0 = ahead). */
    damage(angle) {
      const a = $("gmArc"), v = $("gmVig");
      a.style.transform = `rotate(${angle}rad)`; a.style.transition = "none"; a.style.opacity = 1;
      v.style.transition = "none"; v.style.opacity = 0.9;
      void a.offsetWidth;
      a.style.transition = "opacity .9s"; v.style.transition = "opacity .5s";
      clearTimeout(arcT); arcT = setTimeout(() => { a.style.opacity = 0; v.style.opacity = 0; }, 60);
    },
    radar(angle, show) {
      const r = $("gmRadar");
      r.style.transform = `rotate(${angle}rad)`;
      if (show) { r.style.opacity = 1; clearTimeout(radarT); radarT = setTimeout(() => (r.style.opacity = 0), 4000); }
    },
    crosshair(px, visible = true) {
      const c = $("gmCross"); c.style.display = visible ? "" : "none";
      const g = 4 + px;
      c.children[0].style.top = `${-g - 8}px`; c.children[1].style.top = `${g}px`;
      c.children[2].style.left = `${-g - 8}px`; c.children[3].style.left = `${g}px`;
    },
    ammo(w, mag, reserve, reloading) {
      $("gmWName").textContent = reloading ? `${w.name} · reloading…` : w.name;
      $("gmAmmo").innerHTML = `${mag} <small>/ ${reserve}</small>`;
      $("gmAmmo").style.color = mag === 0 ? "#ff6b5e" : "";
    },
    slots(weapons, cur) { $("gmSlots").innerHTML = weapons.map((w, i) => `<span class="${i === cur ? "on" : ""}">${w.key} ${w.name}</span>`).join(""); },
    health(hp, stamina, role) {
      $("gmHpT").textContent = role === null || String(role).startsWith("♥") ? `${Math.max(0, Math.round(hp))} HP` : "";
      $("gmHp").style.width = Math.max(0, hp) + "%";
      $("gmHp").style.background = hp > 50 ? "#22c55e" : hp > 25 ? "#f5b800" : "#e5483b";
      $("gmSt").style.width = Math.round(stamina * 100) + "%";
      $("gmRole").textContent = role || "";
    },
    board(G, myId, show) {
      const b = $("gmBoard");
      b.hidden = !show;
      if (!show || !G) return;
      const ids = Object.keys(G.players).sort((a, c) => G.players[c].score - G.players[a].score);
      const team = G.mode === "tdm" || G.mode === "ctf";
      b.innerHTML = `<table><tr><th>Player</th>${team ? "<th>Team</th>" : ""}<th>Score</th><th>Takedowns</th><th>Downs</th></tr>` +
        ids.map((id) => {
          const p = G.players[id];
          return `<tr class="${id === myId ? "me" : ""}"><td><span class="gm-dot" style="background:${COLORS[p.slot]}"></span> ${esc(p.name)}</td>${team ? `<td><span class="gm-team ${p.team}">${p.team === "r" ? "RED" : "BLUE"}</span></td>` : ""}<td>${p.score}</td><td>${p.kills}</td><td>${p.deaths}</td></tr>`;
        }).join("") + "</table>";
    },
    lobby(G, { code, myId, isHost, modes, maxPlayers, solo, best }) {
      $("gmLobby").hidden = G.phase !== "lobby";
      $("gmRoom").textContent = code;
      $("gmRoom").hidden = !!solo; $("gmCopy").hidden = !!solo;
      $("gmRoomL").textContent = solo ? "SOLO VS BOTS" : "ROOM CODE";
      const ids = Object.keys(G.players), nBots = ids.filter((id) => G.players[id].net === "bot").length, humans = ids.length - nBots;
      const team = G.mode === "tdm" || G.mode === "ctf";
      $("gmPlayers").innerHTML = ids.map((id) => {
        const p = G.players[id];
        return `<li><span class="gm-dot" style="background:${COLORS[p.slot]}"></span>${esc(p.name)}${id === myId ? " <span class='gm-muted'>(you)</span>" : ""}${isHost && id === myId ? " <span class='gm-muted'>· host</span>" : ""}${p.net === "relay" ? " <span class='gm-muted'>· via relay</span>" : ""}${p.net === "bot" ? " <span class='gm-tag'>BOT</span>" : ""}${team ? ` <span class="gm-team ${p.team}">${p.team === "r" ? "RED" : "BLUE"}</span>` : ""}</li>`;
      }).join("") + (!solo && ids.length < maxPlayers ? `<li class="gm-muted">${isFinite(maxPlayers) ? `${maxPlayers - ids.length} more can join` : "Anyone with the link can join"}</li>` : "");
      for (const b of $("gmModes").children) { b.classList.toggle("on", b.dataset.mode === G.mode); b.disabled = !isHost; }
      $("gmModeInfo").textContent = modes[G.mode].info + (G.mode === "sv" && best ? ` Best: wave ${best}.` : "") + (G.mode === "sv" && nBots ? " (Lobby bots sit this one out.)" : "");
      $("gmBotRow").hidden = !isHost;
      $("gmBotN").textContent = nBots;
      const ds = $("gmDiff");
      if (document.activeElement !== ds && ds.value !== (G.diff || "normal")) ds.value = G.diff || "normal";
      const ok = G.mode === "sv" ? humans >= 1 : ids.length >= 2;
      $("gmStartBtn").hidden = !isHost;
      $("gmStartBtn").disabled = !ok;
      $("gmWait").textContent = isHost ? (ok ? "" : solo ? "Add at least one bot to start." : "Add bots or wait for friends to join. Walk around and try the guns meanwhile!") : "Waiting for the host to start. Try the guns meanwhile!";
    },
    teamScore(G) {
      const team = G.mode === "tdm" || G.mode === "ctf";
      $("gmTS").hidden = !team || G.phase === "lobby";
      if (team) { $("gmTR").textContent = G.ts.r; $("gmTB").textContent = G.ts.b; }
    },
    settings(s, onChange) {
      const pairs = [["gsSens", "goSens", "sens", (v) => v.toFixed(2)], ["gsFov", "goFov", "fov", (v) => v + "°"], ["gsMaster", "goMaster", "master", (v) => Math.round(v * 100)],
        ["gsMusic", "goMusic", "music", (v) => Math.round(v * 100)], ["gsSfx", "goSfx", "sfx", (v) => Math.round(v * 100)]];
      for (const [i, o, k, f] of pairs) {
        const el = $(i); el.value = s[k]; $(o).textContent = f(+s[k]);
        el.oninput = () => { s[k] = +el.value; $(o).textContent = f(s[k]); onChange(s); };
      }
      $("gsInv").checked = s.invert; $("gsInv").onchange = (e) => { s.invert = e.target.checked; onChange(s); };
      $("gsLow").checked = s.low; $("gsLow").onchange = (e) => { s.low = e.target.checked; onChange(s); };
    },
  };
  return api;
}

/** Minimap: the campus drawn once, with players, flags and pings on top. */
export function createMinimap(canvas, data) {
  const B = data.boundary && data.boundary.length > 2 ? data.boundary : null;
  const pts = B || data.buildings.flatMap((b) => b.pts);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const pad = 25;
  const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
  const S = canvas.width, span = Math.max(maxX - minX, maxY - minY), k = S / span;
  const ox = (S - (maxX - minX) * k) / 2, oy = (S - (maxY - minY) * k) / 2;
  const toC = ([x, y]) => [ox + (x - minX) * k, S - (oy + (y - minY) * k)];
  const base = document.createElement("canvas"); base.width = base.height = S;
  const g = base.getContext("2d");
  g.fillStyle = "#16202e"; g.fillRect(0, 0, S, S);
  const poly = (p, fill, stroke, lw = 1) => {
    g.beginPath(); p.forEach((q, i) => { const [a, b] = toC(q); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
  };
  if (B) poly(B, "#22324a", "#b03a26", 2);
  for (const f of data.features) poly(f.pts, f.kind === "parking" ? "#3a4352" : "#2f5a2f");
  g.strokeStyle = "#556377"; g.lineCap = "round";
  for (const r of data.roads) {
    g.lineWidth = Math.max(1, r.w * k * 0.8);
    g.beginPath(); r.pts.forEach((q, i) => { const [a, b] = toC(q); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.stroke();
  }
  for (const b of data.buildings) poly(b.pts, "#8b95a5");
  const ctx = canvas.getContext("2d");

  /** items: [{x, y, color, kind: "me"|"dot"|"flag"|"ping", yaw}] */
  function draw(items) {
    ctx.drawImage(base, 0, 0);
    for (const it of items) {
      const [a, b] = toC([it.x, it.y]);
      ctx.save(); ctx.translate(a, b);
      if (it.kind === "me") {
        ctx.rotate(-it.yaw);
        ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 9); ctx.lineTo(0, 4); ctx.lineTo(-8, 9); ctx.closePath(); ctx.stroke(); ctx.fill();
      } else if (it.kind === "flag") {
        ctx.fillStyle = it.color; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-2, 10); ctx.lineTo(-2, -12); ctx.lineTo(12, -6); ctx.lineTo(-2, 0); ctx.stroke(); ctx.fill();
      } else if (it.kind === "ping") {
        ctx.strokeStyle = it.color; ctx.lineWidth = 3; ctx.globalAlpha = it.alpha ?? 1;
        ctx.beginPath(); ctx.arc(0, 0, 10 + (1 - (it.alpha ?? 1)) * 14, 0, 7); ctx.stroke();
      } else {
        ctx.fillStyle = it.color; ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, 7, 0, 7); ctx.stroke(); ctx.fill();
      }
      ctx.restore();
    }
  }
  return { draw };
}
