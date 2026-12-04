import json,subprocess,html
d=json.load(open('cap.json'))
W,H=1100,500
BG="#0D1424";BAR="#172037";FG="#E6EDF7";DIM="#7F8DA8";GRN="#22C55E";RED="#F87171";YEL="#FBBF24";CY="#7DD3FC"
now=d['now']; 
script=[ # (prompt-line, [(text,color)...] output lines, hold frames)
 ("npx -y @warlockcode/wartools-ai --preset minimal",
  [("MCP server ready. Default-Off: only the 9 tools of the minimal preset are on.",DIM)," "],14),
 ("tools/list",
  [(", ".join(d['names'][:4])+",",CY),(", ".join(d['names'][4:])+"",CY)],16),
 ('tools/call time.now {"timezone":"Asia/Tokyo"}',
  [('{ "ok": true, "data": { "iso": "%s",'%now['iso'],GRN),('    "weekday": "%s", "timezone": "%s" } }'%(now['weekday'],now['timezone']),GRN)],16),
 ('tools/call fs.read_file {"relativePath":"notes.txt"}',
  [('{ "ok": false, "error": { "code": "%s",'%d['disabled']['code'],RED),('    "message": "fs.read_file is disabled under the active Default-Off policy." } }',RED)],20),
 ("npx -y @warlockcode/wartools-ai --preset minimal --enable fs.read_file",
  [("fs.read_file turned on. Everything else is still off.",YEL)],12),
 ('tools/call fs.read_file {"relativePath":"notes.txt"}',
  [('{ "ok": true, "data": { "content": "Deploy day is Friday." } }',GRN)],26),
]
def svg(lines):
    out=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><rect width="{W}" height="{H}" rx="14" fill="{BG}"/><rect width="{W}" height="44" rx="14" fill="{BAR}"/><rect y="30" width="{W}" height="14" fill="{BAR}"/>',
         '<circle cx="28" cy="22" r="7" fill="#FF5F57"/><circle cx="52" cy="22" r="7" fill="#FEBC2E"/><circle cx="76" cy="22" r="7" fill="#28C840"/>',
         f'<text x="{W/2}" y="28" text-anchor="middle" font-family="Menlo,monospace" font-size="15" fill="{DIM}">WarToolsAI · MCP</text>']
    y=92
    for txt,col in lines:
        out.append(f'<text x="34" y="{y}" xml:space="preserve" font-family="Menlo,Monaco,Consolas,monospace" font-size="19" fill="{col}">{html.escape(txt)}</text>'); y+=30
    out.append('</svg>'); return "".join(out)
frames=[]; shown=[]  # shown lines persisted
n=0
def emit(lines,count=1):
    global n
    open(f'frames/f{n:04d}.svg','w').write(svg(lines)); 
    for _ in range(count-1): pass
    return n
fl=[]  # (frame index, repeat)
n=0
def push(lines,rep):
    global n
    open(f'frames/f{n:04d}.svg','w').write(svg(lines)); fl.append(rep); n+=1
for cmd,outl,hold in script:
    for k in range(0,len(cmd)+1,9):
        push(shown+[("$ "+cmd[:k]+"▌",FG)],1)
    shown.append(("$ "+cmd,FG)); push(shown,4)
    for o in outl:
        if isinstance(o,str): o=(o,DIM)
        shown.append(o)
    push(shown,hold)
    if len(shown)>14: shown=shown[-8:]
push(shown+[("",FG),("Only what you turn on runs.  npx -y @warlockcode/wartools-ai",GRN)],40)
open('frames/list.txt','w').write("".join(f"file 'f{i:04d}.png'\nduration {r*0.1:.2f}\n" for i,r in enumerate(fl))+f"file 'f{len(fl)-1:04d}.png'\n")
print(n,"frames")
