/**
 * All CSS of the interface. `#hud` and `#menu` have the `em` of docs/PHONE.md §2: ten design px of GAME_DESIGN 7.1. No text under 11 CSS px,
 * no target of a finger under 48. `#hud[data-mode]`: `desk`, `wide` (touch controls lie over the view) or `tall`; see `layout.js`.
 */
const EM = 'font:400 10px/1.3 var(--body);font-size:clamp(4px,min(100cqw/128,100cqh/72),20px)';
const EM_TALL = 'font-size:clamp(4.5px,100cqw/72,20px)';

export const CSS = `
#hud,#menu{position:absolute;inset:0;pointer-events:none;color:#fff;${EM};
  --cobalt:#1F4E8C;--pale:#8FB3E8;--lamp:#3B82F6;--terra:#C4683F;--turq:#2BA6A0;--ochre:#D9A441;--cream:#F3EBD2;--ink:#1B1B1D;
  --l:calc(2.4em + var(--safe-left,0px));--r:calc(2.4em + var(--safe-right,0px));--t:calc(2.4em + var(--safe-top,0px));--b:calc(2.4em + var(--safe-bottom,0px))}
#app[data-layout=tall] #hud,#app[data-layout=tall] #menu{${EM_TALL}}
#hud{z-index:1;transition:opacity .2s;overflow:hidden}
#hud.off{opacity:0;visibility:hidden}
#hud [hidden],#menu [hidden]{display:none!important}
#hud svg,#menu svg{display:block}
#hud button{-webkit-appearance:none;appearance:none;border:0;margin:0;color:inherit;background:none;border-radius:0;outline:none}
#hud .west,#hud .east,#hud .south,#hud .corner{position:absolute;display:flex;flex-direction:column}
#hud .west{left:var(--l);top:var(--t);width:32em;align-items:flex-start;gap:1em}
#hud .east{right:var(--r);top:var(--t);width:21.6em}
#hud .corner{left:var(--l);bottom:var(--b)}
#hud .dimmable{transition:opacity .3s}
#hud.dim .dimmable{opacity:.5}

/* A: the objective */
.objective{box-sizing:border-box;width:100%;padding:.8em 1.2em .9em;background:rgba(27,27,29,.78);border-left:.4em solid var(--terra);display:none;animation:hud-in .25s ease-out}
.objective.on{display:block}
.objective h2{margin:0;font:600 1.1em/1.3 var(--sign);font-size:max(1.1em,11px);letter-spacing:.08em;text-transform:uppercase;color:var(--pale)}
.objective .lines{font:500 1.6em/1.3 var(--body);font-size:max(1.6em,13px)}
.objective p{margin:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.objective s{display:none;text-decoration-color:var(--terra);text-decoration-thickness:.12em}
.objective.changing s{display:block}.objective.changing p{display:none}
.objective .extra{display:flex;align-items:center;justify-content:space-between;gap:1em;min-height:2.6em;margin-top:.4em}
.objective .time{font:700 2.2em/1 var(--sign);font-size:max(2.2em,15px);font-variant-numeric:tabular-nums}
.objective .late{color:#F08A5D;animation:hud-pulse 1s infinite}
.objective .meter{display:flex;align-items:center;justify-content:flex-end;gap:.8em;flex:1;min-width:0}
.objective small{font:600 1em/1 var(--sign);font-size:max(1em,11px);letter-spacing:.06em;text-transform:uppercase}
.track{display:block;position:relative;overflow:hidden;background:rgba(0,0,0,.5)}
.track i{position:absolute;inset:0;transform-origin:0 50%}
.objective .track{flex:0 1 15em;min-width:3em;height:max(.6em,4px);background:rgba(255,255,255,.22)}
.objective .track i{background:var(--ochre);transition:transform .3s}
.objective.flash{animation:hud-flash .4s .6s}

/* B: heading tape and heat */
.north-row{position:absolute;left:50%;top:calc(2em + var(--safe-top,0px));margin-left:calc(-17em - var(--tape-shift,0px));width:34em}
#hud .tape{position:relative;height:2.8em;min-height:15px}
.tape .window{position:absolute;inset:0;overflow:hidden;background:rgba(27,27,29,.7)}
.tape .strip{position:absolute;left:17em;top:0;width:${(490 * 34) / 120}em;height:100%;will-change:transform}
.tape .strip>svg{position:absolute;inset:0;width:100%;height:100%;stroke:rgba(255,255,255,.75);stroke-width:1;fill:none}
.tape .strip path{vector-effect:non-scaling-stroke}
.tape .strip span{position:absolute;top:0;width:0;height:100%;display:flex;align-items:flex-end;justify-content:center}
.tape .strip b{font:600 1.3em/1.1 var(--sign);font-size:max(1.3em,11px);text-shadow:0 0 2px #1B1B1D}
.tape .strip .north{color:#F08A5D}
.tape .marks span{position:absolute;left:17em;bottom:-.35em;width:0;display:flex;justify-content:center}
.tape .marks b{position:relative;width:max(1.3em,9px);flex:none;filter:drop-shadow(0 0 1px rgba(27,27,29,.8))}
.tape .marks .out b::after{content:"";position:absolute;top:50%;left:50%;margin:-.35em;border:.35em solid transparent;border-left-color:#fff;transform:rotate(calc((1 - var(--side))*90deg)) translateX(max(1.35em,9px))}
.tape .lubber{position:absolute;left:50%;top:0;width:2px;margin-left:-1px;height:100%;background:#fff}
.tape .lubber::after{content:"";position:absolute;left:1px;top:100%;margin-left:-.5em;border:.5em solid transparent;border-top:0;border-bottom:.65em solid #fff;filter:drop-shadow(0 1px 1px rgba(0,0,0,.6))}
.tape .far{position:absolute;right:0;top:100%;margin-top:.35em;font:600 1.2em/1.2 var(--sign);font-size:max(1.2em,11px);text-shadow:0 0 3px #000,0 1px 2px #000}
.heat{width:10.2em;opacity:0;transition:opacity .6s;pointer-events:none}
.heat.on{opacity:1;transition:none}
.north-row .heat{position:absolute;left:50%;top:3.6em;margin-left:-5.1em}
.heat .pips{display:flex;justify-content:center;gap:.8em;width:max-content;margin:0 auto;background:rgba(27,27,29,.5);box-shadow:0 0 0 .35em rgba(27,27,29,.5)}
.heat .pip{width:1.4em;height:1.4em;flex:none;color:var(--lamp);filter:drop-shadow(0 0 .1em rgba(10,20,40,.9))}
.heat .pip svg{width:100%;height:100%}
.heat .glass{fill:currentColor;stroke:#fff;stroke-width:.5}
.heat.seen .pip{animation:hud-blink .5s steps(1) infinite}
.heat.seen .pip:nth-child(even){animation-delay:-.25s}
.heat.searching .pip{opacity:.86;filter:drop-shadow(0 0 .35em var(--lamp))}
.heat .pip.pop svg{animation:hud-pop .2s ease-out}
.heat .search{height:max(.2em,2px);margin-top:.4em;background:rgba(27,27,29,.6);visibility:hidden}
.heat.searching .search{visibility:visible}
.heat .search i{display:block;height:100%;background:#9CC3FF;transform-origin:0 50%}

/* C: tile map, plates, clock and money */
.chart{position:relative;box-sizing:border-box;width:21.6em;height:21.6em;padding:.8em;background:var(--cobalt);box-shadow:0 .2em .8em rgba(10,20,40,.35)}
.chart canvas{display:block;width:20em;height:20em}
.chart .frame{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.chart .needle{position:absolute;left:0;top:0;width:0;height:0;pointer-events:none}
.chart .needle svg{position:absolute;width:1.2em;height:1.1em;left:-.6em;top:-.55em}
#app[data-touch] .chart{pointer-events:auto}
.plate-zone,.plate-street{box-sizing:border-box;display:flex;align-items:center;padding:0 .9em;overflow:hidden;white-space:nowrap}
.plate-zone{margin-top:.4em;height:max(2.2em,15px);background:var(--cobalt);border:1px solid rgba(255,255,255,.85);box-shadow:0 0 0 1px var(--cobalt)}
.plate-street{margin-top:.2em;height:max(2em,15px);background:#fff;color:var(--ink)}
.plate-street.none{visibility:hidden}
.plate-zone span,.plate-street span{overflow:hidden;text-overflow:ellipsis;transition:opacity .2s}
.plate-zone span{font:600 1.4em/1.3 var(--sign);font-size:max(1.4em,11px);letter-spacing:.05em;text-transform:uppercase}
[data-mode=tall] .plate-zone{height:auto;min-height:max(2.2em,15px);white-space:normal}
[data-mode=tall] .plate-zone span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;text-wrap:balance}
.plate-zone span.tight{flex:none;overflow:visible;letter-spacing:0;transform-origin:0 50%}
.plate-street span{font:600 1.3em/1.3 var(--sign);font-size:max(1.3em,11px)}
.swap span{opacity:0}
.purse{display:flex;justify-content:space-between;align-items:center;margin-top:.4em;height:max(2.2em,18px);font:700 1em/1 var(--sign);text-shadow:0 0 3px rgba(0,0,0,.9),0 1px 2px #000}
.purse b{font:700 1.8em/1 var(--sign);font-size:max(1.8em,14px);font-variant-numeric:tabular-nums}
.purse .date,.chart .date{display:none;font:600 1.2em/1 var(--sign);font-size:max(1.2em,11px);white-space:nowrap;font-style:normal}
[data-mode=desk] .dated .purse .date{display:block}
[data-mode=desk] .dated .purse b{font-size:1.4em}
[data-mode=wide] .dated .chart .date,[data-mode=tall] .dated .chart .date{display:block;position:absolute;left:.8em;right:.8em;bottom:.8em;padding:.2em 0;box-sizing:border-box;text-align:center;background:var(--cobalt);color:#fff;font-size:11px}
[data-mode=wide] .dated .purse b,[data-mode=tall] .dated .purse b{font-size:max(1.5em,12px)}
.purse .money{transition:color .4s;white-space:nowrap}
[data-mode=wide] .purse.long b,[data-mode=tall] .purse.long b{font-size:max(1.3em,11px)}
.purse .up{color:#6FE0D8;transition:none}.purse .down{color:#FF9A6C;transition:none}

/* D: health, armour, weapon */
.vitals{display:flex;flex-direction:column;gap:.4em;transition:opacity .8s}
.vitals.calm{opacity:.4}
.vitals .bar{display:flex;align-items:center;gap:.8em;width:20.2em;height:max(1.4em,11px)}
.vitals svg{width:max(1.4em,11px);height:max(1.4em,11px);flex:none;filter:drop-shadow(0 0 1px #000)}
.vitals .health svg{fill:#E07A4C}.vitals .armour svg{fill:#6FA6FA}
.vitals .track{flex:1;height:max(.6em,5px);background:rgba(0,0,0,.5);box-shadow:0 0 0 1px rgba(0,0,0,.28)}
.vitals .fill{background:#D06C41}.vitals .armour .fill{background:var(--lamp)}
.vitals .lost{background:#fff;transition:transform .4s ease-in}
.vitals .low{animation:hud-pulse 1s infinite}
.arms{pointer-events:none}
.state{position:relative}
.corner .arms{position:absolute;left:21.8em;bottom:0}
.west .state{display:flex;flex-wrap:wrap;align-items:center;gap:.6em 1em}
[data-mode=wide] .west .vitals .bar{width:19em}
.arms .chip,.arms .strip{display:flex;align-items:center;height:3.6em;min-height:24px}
.arms .chip{box-sizing:border-box;width:max-content;min-width:9.6em;justify-content:center;gap:.3em;padding:0 .4em;background:rgba(27,27,29,.72)}
.arms .arm{display:flex;align-items:center;justify-content:center;fill:#fff}
.arms .arm svg{width:4em;height:2em;min-width:28px;min-height:14px}
.arms b{font:700 1.6em/1 var(--sign);font-size:max(1.6em,13px);font-variant-numeric:tabular-nums;white-space:nowrap}
.arms .empty b{color:#FF9A6C}
.arms .strip{gap:.6em}
.arms .strip .arm{box-sizing:border-box;width:5.6em;min-width:38px;height:100%;background:rgba(27,27,29,.72);border-bottom:.3em solid transparent;border-top:.3em solid transparent}
.arms .strip .now{border-bottom-color:#4D86D6;background:rgba(27,27,29,.9)}

/* E: vehicle cluster and station */
.cluster{position:absolute;right:var(--r);bottom:var(--b);width:16em;height:10em;display:none;transform-origin:100% 100%;font-family:var(--sign)}
.cluster.on{display:block;animation:hud-in .25s ease-out}
.cluster .dial{position:absolute;inset:0;width:100%;height:100%;fill:none;overflow:visible}
.cluster .back{fill:rgba(27,27,29,.5)}
.cluster .rail{stroke:rgba(255,255,255,.3);stroke-width:3}
.cluster .revs{stroke:#fff;stroke-width:3.4}
.cluster .rail.red{stroke:rgba(196,104,63,.6)}.cluster .revs.red{stroke:#F07B45}
.cluster .speed{position:absolute;left:0;right:0;bottom:.38em;text-align:center;font-weight:700;font-size:5.6em;line-height:1;font-variant-numeric:tabular-nums;text-shadow:0 0 .1em rgba(0,0,0,.6)}
.cluster .unit{position:absolute;left:0;right:0;bottom:.3em;text-align:center;font-weight:600;font-size:max(1.1em,11px);line-height:1;letter-spacing:.06em;text-transform:uppercase}
.cluster .gear{position:absolute;left:0;top:0;width:1.3em;height:1.3em;min-width:17px;min-height:17px;display:flex;align-items:center;justify-content:center;background:rgba(27,27,29,.78);font-weight:700;font-size:max(2em,13px);line-height:1}
.cluster .wrench{position:absolute;right:0;top:0;width:max(1.8em,14px);height:max(1.8em,14px);fill:#fff;visibility:hidden;filter:drop-shadow(0 0 2px #000)}
.cluster .wrench.on{visibility:visible}.cluster .wrench.bad{fill:#FF9A6C;animation:hud-blink 1s steps(1) infinite}
.station{position:absolute;right:var(--r);bottom:calc(13.2em + var(--safe-bottom,0px));display:flex;align-items:stretch;gap:8px;max-width:34em;opacity:0;visibility:hidden;transform:translateY(.6em);transition:opacity .25s,transform .25s,visibility .25s;pointer-events:none}
.station.on{opacity:1;visibility:visible;transform:none}
.station .plate{box-sizing:border-box;display:flex;align-items:center;gap:.8em;min-width:20em;min-height:2.4em;padding:.3em 1em;background:var(--cobalt);border:1px solid var(--cream)}
.station .plate>svg{flex:none;width:max(1.6em,13px);height:max(1.6em,13px);fill:#F7B84B}
.station .words{min-width:0}
.station b,.station span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.station b{font:700 1.5em/1.15 var(--sign);font-size:max(1.5em,13px);letter-spacing:.02em}
.station .words span{font:500 1.2em/1.25 var(--body);font-size:max(1.2em,11px);color:var(--cream)}
#hud .station .turn{display:none;align-items:center;justify-content:center;flex:none;width:48px;height:48px;padding:0;background:rgba(27,27,29,.7);pointer-events:auto;touch-action:none}
.station .turn svg{width:24px;height:24px;fill:#fff}
#hud .station .turn:active{background:var(--cream)}#hud .station .turn:active svg{fill:var(--cobalt)}
#app[data-touch] #hud .station.on .turn{display:flex}

/* F, H: subtitles and prompt */
#hud .south{left:50%;bottom:calc(5.6em + var(--safe-bottom,0px));width:var(--south-w,72em);max-width:calc(100% - 4.8em);transform:translateX(-50%);align-items:center;gap:1.2em}
.slot{position:relative;display:flex;align-items:flex-end;justify-content:center;min-height:5.6em;width:100%}
.subtitle{margin:0;box-sizing:border-box;max-width:100%;padding:.25em .9em;background:rgba(27,27,29,.62);font:500 1.8em/1.28 var(--body);font-size:max(1.8em,14px);text-align:center;opacity:0;visibility:hidden;transition:opacity .15s,visibility .15s}
.subtitle .two{display:block;max-height:2.56em;overflow:hidden}
.subtitle.gauge{position:absolute;left:0;bottom:0;width:100%;pointer-events:none;transition:none}.gauge .two{max-height:none}
.subtitle.on{opacity:1;visibility:visible}
/* Upright the slip lies where the words stand. */
#hud[data-mode=tall].signing .subtitle{opacity:0;visibility:hidden}
.subtitle b{font:600 .72em/1 var(--sign);font-size:max(.72em,11px);letter-spacing:.06em;text-transform:uppercase;color:#F39A72;margin-right:.7em}
.prompt{display:flex;gap:1.6em;opacity:0;visibility:hidden;transition:opacity .15s,visibility .15s}
.prompt.on{opacity:1;visibility:visible}
.ask{display:flex;align-items:center;gap:.8em;height:2.8em;min-height:22px;padding:0;font:500 1em/1 var(--body);color:#fff;white-space:nowrap;cursor:pointer}
kbd{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-width:1.75em;height:1.75em;padding:0 .4em;background:#fff;color:#1B1B1D;border-radius:.2em;border-bottom:.14em solid #B9B4A4;font:700 1.6em/1 var(--sign);font-size:max(1.6em,13px)}
.ask span{font-size:max(1.6em,14px)}
.prompt .ask span{padding:.32em .7em;background:rgba(27,27,29,.66)}
.prompt .ask kbd+span{margin-left:-.5em}
.prompt .bare{gap:0}.prompt .bare kbd{display:none}.prompt .bare span{margin:0}

/* G: postcards */
.notes{display:flex;flex-direction:column;gap:.8em;width:21.6em}
.east .notes{margin-top:1em}
.note{box-sizing:border-box;display:flex;align-items:center;gap:.9em;min-height:6.4em;padding:.7em .8em .7em 1.1em;background:var(--cream);color:var(--ink);border:1px solid #B9B4A4;box-shadow:.2em .3em 0 rgba(10,20,40,.35);animation:hud-slide .25s ease-out}
.note p{flex:1;margin:0;font:500 1.3em/1.28 var(--body);font-size:max(1.3em,12px);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.note b{font:700 1.15em/1 var(--sign);color:#1B7E79}.note .loss{color:#A2431F}
.note .stamp{flex:none;width:2.8em;height:3.4em;min-width:22px;min-height:27px;transform:rotate(3deg)}
.note .stamp svg{width:100%;height:100%}
.note.out{animation:hud-slide-out .25s ease-in both}
[data-mode=tall] .note{animation-name:hud-slide-west}[data-mode=tall] .note.out{animation-name:hud-slide-west-out}
[data-mode=wide] .note{animation-name:hud-drop}[data-mode=wide] .note.out{animation-name:hud-drop-out}

/* Papers */
.postal{position:absolute;left:50%;bottom:calc(4.8em + var(--safe-bottom,0px));width:56em;min-height:19.2em;box-sizing:border-box;margin-left:-28em;display:flex;background:var(--cream);color:var(--ink);box-shadow:.4em .6em 0 rgba(10,20,40,.4);animation:hud-rise .3s ease-out;pointer-events:auto;cursor:pointer}
.postal.out{animation:hud-sink .3s ease-in both}
.postal .front{position:relative;flex:0 0 50%;overflow:hidden;box-sizing:border-box;border:.8em solid var(--cream);border-right-width:.4em}
.postal .front svg{position:absolute;inset:0;width:100%;height:100%}
.postal .front h2{position:absolute;left:.4em;right:.4em;bottom:.25em;margin:0;font:700 2.4em/1.05 var(--sign);font-size:max(2.4em,15px);text-transform:uppercase;letter-spacing:.03em;color:var(--cream);text-shadow:0 .06em 0 #0E2748,0 0 .3em rgba(10,23,48,.85)}
.postal .address{position:relative;flex:1;box-sizing:border-box;display:flex;flex-direction:column;padding:8.4em 1.4em .2em;border-left:1px solid #B9B4A4;margin:.8em 0}
.postal .mark{position:absolute;left:1.2em;top:.6em;width:9em}
.postal .seal{position:absolute;left:9.4em;top:.2em;box-sizing:border-box;width:6.4em;height:6.4em;border:.15em solid rgba(27,27,29,.6);border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;transform:rotate(-10deg);opacity:.75;font-family:var(--sign)}
.postal .seal b{font-size:max(.95em,7px);line-height:1.05;text-transform:uppercase;max-width:5.8em;overflow:hidden}.postal .seal span{font-size:max(1.1em,8px);font-weight:600}
.postal .selo{position:absolute;right:1.2em;top:0;width:4.4em;height:5.4em}
.postal .selo svg{width:100%;height:100%}
.postal .ink{position:absolute;left:.7em;top:2.35em;font:700 2.6em/1 var(--sign);font-size:max(2.6em,16px);letter-spacing:.14em;text-transform:uppercase;color:var(--cobalt);transform:rotate(-8deg);transform-origin:0 50%;opacity:.92}
.postal ul{list-style:none;margin:0;padding:.7em 0 0;border-top:1px solid #B9B4A4}
.postal li{font:500 1.5em/1.35 var(--body);font-size:max(1.5em,12px)}
.postal li:first-child:not(:only-child){font-family:var(--sign);font-weight:700}
.postal.failed .front svg{filter:grayscale(1)}.postal.failed .ink{color:#5C6470}.postal.failed .selo{filter:grayscale(1)}
.postal .choices{display:flex;margin-top:auto;padding-top:.8em;gap:1.6em;justify-content:flex-end}
.postal .ask{color:var(--ink)}
.slip .ask{color:var(--ink)}
.slip{position:absolute;left:50%;bottom:calc(12em + var(--safe-bottom,0px));box-sizing:border-box;width:30em;min-height:18em;margin-left:-15em;padding:1.5em 1.8em 1.1em;background:#F7F4EA;color:var(--ink);box-shadow:.3em .5em 0 rgba(10,20,40,.35);transform:rotate(2deg);display:flex;flex-direction:column;animation:hud-slip .35s ease-out;pointer-events:auto;
  background-image:repeating-linear-gradient(0deg,transparent 0 2.3em,rgba(31,78,140,.08) 2.3em calc(2.3em + 1px))}
.slip header{display:flex;justify-content:space-between;align-items:baseline;gap:.6em;padding-bottom:.6em;border-bottom:2px solid var(--ink)}
.slip h2{margin:0;font:700 1.7em/1.1 var(--sign);font-size:max(1.7em,14px);letter-spacing:.02em;text-transform:uppercase}
.slip header span,.slip h2,.slip dt{white-space:nowrap}
.slip header span,.slip dd{font:600 1.3em/1.3 ui-monospace,"Courier New",monospace;font-size:max(1.3em,11px)}
.slip dl{display:grid;grid-template-columns:auto 1fr;gap:.35em 1.6em;margin:.8em 0 .4em;flex:1;align-content:start}
.slip dt{font:500 1.3em/1.3 var(--body);font-size:max(1.3em,11px);color:#5C6470}.slip dd{margin:0}
.slip footer{display:flex;justify-content:flex-end}
.slip kbd,.postal kbd{border:1px solid #B9B4A4;border-bottom-width:2px}
.cream{position:absolute;inset:0;background:var(--cream);opacity:0;transition:opacity .4s}
.cream.on{opacity:1}
#app[data-touch] .postal .ask,#app[data-touch] .slip .ask{min-height:48px;min-width:48px;justify-content:center;padding:0 12px;background:var(--cobalt);color:#fff}

/* The radio button of a touch screen */
.radio-key{position:absolute;box-sizing:border-box;width:56px;height:56px;padding:0;border:2px solid rgba(255,255,255,.7)!important;border-radius:16px!important;background:rgba(27,27,29,.42)!important;pointer-events:auto;touch-action:none;display:none;align-items:center;justify-content:center}
.radio-key svg{width:26px;height:26px;fill:#fff}
.radio-key:active{background:var(--cream)!important}.radio-key:active svg{fill:var(--cobalt)}
#app[data-touch] .radio-key.on{display:flex}
#app[data-layout=wide] #touch.idle~#hud .radio-key{opacity:.55}
[data-mode=wide] .radio-key{top:calc(76px + var(--safe-top,0px));right:calc(var(--touch-map-right,24px) + 128px + var(--safe-right,0px))}
[data-mode=tall] .radio-key{font-size:1em;width:48px;height:48px;left:var(--l);bottom:var(--b)}

/* Touch controls over a wide view: health goes up under the objective, the cluster above the pedals, the small buttons into two rows */
[data-mode=wide] .station{left:var(--radio-left);top:var(--radio-top);right:auto;bottom:auto;max-width:var(--radio-w)}
/* The two buttons of combat stand between the horn and the station: it moves on by their width, and is that much shorter. */
#app.armed-ride [data-mode=wide] .station{max-width:calc(var(--radio-w) - var(--arms-w,0px))}
[data-mode=tall] .station{left:var(--l);right:auto;bottom:var(--b);max-width:calc(100% - 22em)}
[data-mode=tall] .station .plate{min-width:0;flex:0 1 auto}
[data-mode=wide] .chart{font-size:calc(1em*var(--chart-k,1));margin-left:auto}
[data-mode=wide] .notes{position:absolute;left:var(--notes-left);top:var(--notes-top);width:var(--notes-w);transition:opacity .3s}
#hud.dim>.notes{opacity:.5}
/* The sight of combat goes with the display. */
#hud.off~#combat .sight{opacity:0}
[data-mode=wide] .cluster{right:var(--cluster-right);bottom:var(--cluster-bottom);transform:scale(var(--cluster-k,1))}
#hud[data-mode=wide] .south{left:var(--south-x,50%);bottom:var(--south-b);max-width:none}
[data-mode=wide] .postal{--pw:min(56em,var(--south-w) + 16px);left:var(--south-x,50%);width:var(--pw);margin-left:calc(var(--pw)/-2)}
[data-mode=wide] .slip{--pw:max(30em,264px);width:var(--pw);margin-left:calc(var(--pw)/-2)}
#app[data-layout=wide][data-touch] #touch [data-touch=enterExit]{top:calc(76px + var(--safe-top,0px))!important;right:calc(var(--touch-map-right,24px) + var(--safe-right,0px))!important}
#app[data-layout=wide][data-touch] #touch [data-touch=cameraNext],#app[data-layout=wide][data-touch] [data-ride=foot] #touch [data-touch=interact]{top:calc(76px + var(--safe-top,0px))!important;right:calc(var(--touch-map-right,24px) + 64px + var(--safe-right,0px))!important}
#app[data-layout=wide][data-touch] [data-ride=vehicle] #touch [data-touch=interact]{top:calc(76px + var(--safe-top,0px))!important;right:calc(var(--touch-map-right,24px) + 192px + var(--safe-right,0px))!important}

/* Tall */
#hud[data-mode=tall] .west{width:min(40em,calc(100% - 21.6em - 6.2em))}
[data-mode=tall] .north-row .tape{display:none}
[data-mode=tall] .heat{margin:0}
#hud[data-mode=tall] .south{bottom:var(--b);width:calc(100% - 4.8em)}
[data-mode=tall] .slot{min-height:0}
#hud[data-mode=tall] .south.riding{bottom:var(--south-b,calc(13.6em + var(--safe-bottom,0px)))}
[data-mode=tall] .notes{width:26em}
[data-mode=tall] .postal{width:64em;margin-left:-32em;min-height:22em}
[data-mode=tall] .slip{width:44em;margin-left:-22em}

@keyframes hud-in{from{opacity:0}to{opacity:1}}
@keyframes hud-pulse{50%{opacity:.45}}
@keyframes hud-flash{0%,60%{border-left-color:#fff}}
@keyframes hud-blink{0%{opacity:1;filter:drop-shadow(0 0 .8em var(--lamp)) brightness(1.25)}50%{opacity:.38}}
@keyframes hud-pop{from{transform:scale(1.4)}}
@keyframes hud-slide{from{transform:translateX(26em)}}
@keyframes hud-slide-out{to{transform:translateX(26em)}}
@keyframes hud-slide-west{from{transform:translateX(-40em)}}
@keyframes hud-slide-west-out{to{transform:translateX(-40em)}}
@keyframes hud-drop{from{opacity:0;transform:translateY(-1.6em)}}
@keyframes hud-drop-out{to{opacity:0;transform:translateY(-1.6em)}}
@keyframes hud-rise{from{transform:translateY(28em)}}
@keyframes hud-sink{to{transform:translateY(28em)}}
@keyframes hud-slip{from{transform:rotate(-3deg) translateY(4em);opacity:0}}
@media (prefers-reduced-motion:reduce){
  .note,.note.out,.postal,.postal.out,.slip{animation-name:hud-in!important}
  .note.out,.postal.out{animation-direction:reverse}
  .heat.seen .pip,.cluster .wrench.bad{animation:hud-pulse 1s infinite!important}
  .heat .pip.pop svg{animation:none}
}

/* The menu */
#menu{z-index:10;bottom:calc(-1*var(--deck-h,0px))}
#menu button{-webkit-appearance:none;appearance:none;border-radius:0}
#menu .veil{position:absolute;inset:0;background:rgba(27,27,29,.35);pointer-events:auto;display:none;touch-action:none}
#menu .veil.on{display:block;animation:hud-in .15s}
#menu .panel{position:absolute;left:0;top:0;bottom:0;box-sizing:border-box;width:max-content;min-width:min(100%,calc(max(48em,284px) + var(--safe-left,0px)));max-width:100%;display:flex;flex-direction:column;
  padding:calc(5em + var(--safe-top,0px)) 0 calc(2.4em + var(--safe-bottom,0px)) calc(6.4em + var(--safe-left,0px));background:rgba(27,27,29,.78)}
#menu .panel.wide{width:min(calc(82em + var(--safe-left,0px)),100%)}
#menu .panel.full{width:100%}
#menu .name{flex:none;margin:0 0 2.6em -.6em}
#menu .name svg{height:max(13em,72px)}
#menu .bar{flex:none;display:flex;align-items:center;margin:0 0 1em -1.2em;padding:0;border:0;background:none;color:#fff;min-height:48px;font:700 3.4em/1.1 var(--sign);font-size:max(3.4em,22px);letter-spacing:.03em;text-transform:uppercase;cursor:pointer;text-align:left;outline:none}
#menu .bar::before{content:"";width:.5em;height:.5em;margin:0 .5em 0 .4em;border:solid var(--terra);border-width:0 0 .16em .16em;transform:rotate(45deg)}
#menu .scroll{flex:1 1 auto;min-height:0;overflow:hidden auto;overscroll-behavior:contain;touch-action:pan-y;padding:0 2.4em 0 2.8em;margin-left:-2.8em;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.4) transparent}
#menu .scroll *{touch-action:pan-y}
#menu .entries button{min-height:1.572em;white-space:normal}
#menu .entries button:focus-visible{outline:2px solid var(--pale);outline-offset:-2px}
#app[data-touch] #menu .entries button{min-height:48px}
#menu .credit{flex:none;margin:0;padding:1.4em 2.4em 0 0;width:0;min-width:calc(100% - 1px);box-sizing:border-box;font-size:max(1.1em,11px);line-height:1.3;opacity:.85}
#menu .row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 12px;box-sizing:border-box;min-height:48px;padding:4px 8px;border-bottom:1px solid rgba(255,255,255,.14);border-left:3px solid transparent;font-size:max(1.8em,15px)}
#menu .row.sel{border-left-color:var(--terra);background:rgba(255,255,255,.07)}
#menu .row .label small,#menu .row .go small{display:block;font-size:max(.75em,11px);opacity:.75}
#menu .row .value{font:600 1.1em/1 var(--sign);margin-left:auto}
#menu .row button{font:600 1.1em/1.1 var(--sign);color:#fff;border:0;background:none;cursor:pointer;outline:none;min-height:40px;padding:0 .8em}
#app[data-touch] #menu .row button{min-height:48px;min-width:48px}
#menu .row button:focus-visible,#menu .track:focus-visible{outline:2px solid var(--pale)}
#menu .row .go{display:flex;align-items:center;justify-content:space-between;gap:1em;width:100%;padding:0;text-align:left;font:400 1em/1.2 var(--body)}
#menu .row .go b{font:600 1.1em/1 var(--sign);margin-left:auto}
#menu .row .go::after{content:"";flex:none;width:.45em;height:.45em;border:solid var(--pale);border-width:.14em .14em 0 0;transform:rotate(45deg);margin-right:4px}
#menu .row .go.act{flex-wrap:wrap;justify-content:flex-start}#menu .row .go.act small{flex-basis:100%}
#menu .row .go.act::after,#menu .row .go.pick::after{display:none}
#menu .row .go.pick{justify-content:flex-start}
#menu .row .go.pick[aria-pressed=true]{font-weight:700;color:#F0DDB0}
#menu .row .go.pick[aria-pressed=true]::before{content:"";flex:none;width:.6em;height:.6em;border-radius:50%;background:var(--terra)}
#menu .seg{display:flex;flex:1 1 auto;justify-content:flex-end;gap:2px;max-width:100%;flex-wrap:wrap}
#menu .seg button{flex:0 1 auto;background:rgba(255,255,255,.14);padding:0 .72em}
#menu .seg.many{flex:1 0 100%;flex-wrap:nowrap;margin-bottom:6px}
#menu .seg.many button{flex:1 1 auto;padding:0 .2em}
#menu .seg button[aria-pressed=true]{background:var(--cream);color:var(--cobalt)}
#menu .track{overflow:visible;background:none;flex:1 0 100%;height:48px;cursor:pointer;outline:none;touch-action:pan-y}
#menu .track::before{content:"";position:absolute;left:12px;right:12px;top:22px;height:4px;border-radius:2px;background:rgba(255,255,255,.3)}
#menu .track i{inset:auto;left:calc(12px + var(--at,0)*(100% - 24px));top:12px;width:24px;height:24px;margin-left:-12px;border-radius:50%;background:var(--cream);box-shadow:0 0 0 3px var(--cobalt);pointer-events:none}
#menu .row.text{border:0;min-height:0;padding:6px 8px}
#menu .row.text p{margin:0;line-height:1.42;max-width:44em}#menu .row.text .small{font-size:max(.68em,11px);opacity:.85}
#menu .row.text h3{margin:.9em 0 0;font:700 1.15em/1.2 var(--sign);letter-spacing:.06em;text-transform:uppercase;color:var(--pale)}
#menu .row.keys{min-height:38px;flex-wrap:nowrap}
#menu .glyphs{display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap}
#menu kbd{font-size:max(.85em,13px);height:1.8em}
#menu .row.figure{border:0;padding:8px}
#menu .row[data-id=mark] svg{height:max(8em,90px)}
#menu .row[data-id=playing]{justify-content:flex-start;flex-wrap:nowrap;gap:12px;padding:12px;margin-bottom:8px;background:var(--cobalt);border:1px solid var(--cream)}
#menu .row[data-id=playing]>svg{flex:none;width:30px;height:30px;fill:#F7B84B}
#menu .row[data-id=playing] b,#menu .row[data-id=playing] span{display:block}
#menu .row[data-id=playing] b{font:700 1.3em/1.15 var(--sign)}
#menu .row[data-id=playing] span{font-size:max(.85em,13px);color:var(--cream)}
#menu .full .scroll{display:flex;flex-direction:column}
#menu .full .rows{flex:1;display:flex;min-height:0}
#menu .row[data-id=chart]{position:relative;flex:1;display:flex;padding:.8em;background:var(--cobalt);border:0;font-size:1em;min-height:0}
#menu .row[data-id=chart] canvas{position:absolute;inset:.8em;width:calc(100% - 1.6em);height:calc(100% - 1.6em);background:#E2E6D6}
#menu .row[data-id=chart] p:empty{display:none}
#menu .row[data-id=chart] p{position:absolute;left:.8em;bottom:.8em;margin:0;padding:.4em .9em;background:var(--cobalt);font:600 2em/1.2 var(--sign);font-size:max(2em,14px)}
#menu .resume{position:absolute;inset:0;display:none;align-items:center;justify-content:center;border:0;margin:0;width:100%;background:rgba(27,27,29,.5);color:#fff;font:600 3.6em/1.2 var(--sign);font-size:max(3.6em,20px);pointer-events:auto;cursor:pointer;outline:none}
#menu .resume.on{display:flex}
#menu .resume span{padding:.5em 1.2em;background:var(--cobalt);border:.08em solid #fff}
#menu .resume[disabled]{cursor:default}
#menu .busy{position:absolute;left:50%;bottom:calc(3em + var(--safe-bottom,0px));transform:translateX(-50%);display:none;padding:.5em 1.1em;background:var(--cobalt);border:1px solid #fff;font:600 2.2em/1.3 var(--sign);font-size:max(2.2em,15px);white-space:nowrap}
#menu .busy.on{display:block}
#app[data-over-title] #hud{display:none}
.device-report button{border:0;min-height:48px;min-width:48px;padding:0 18px;background:#1F4E8C;color:#fff;font:600 18px/1 var(--sign);cursor:pointer;pointer-events:auto}
@container (max-height:460px){
  #menu .panel{padding-top:calc(8px + var(--safe-top,0px));padding-bottom:calc(6px + var(--safe-bottom,0px))}
  #menu .name{margin:0 0 4px}#menu .name svg{height:48px}
  #menu .bar{margin-bottom:0}
  #menu .entries{display:grid;grid-auto-flow:column;grid-template-rows:repeat(var(--lines,6),auto);column-gap:36px;justify-content:start}
  #menu .entries button{font-size:max(2.8em,18px)}
  #menu .credit{padding-top:4px;max-width:none}
}
#app[data-layout=tall] #menu .panel{width:100%}
`;
