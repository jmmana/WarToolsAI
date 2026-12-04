import json,subprocess,sys
def session(args,calls):
    p=subprocess.Popen(["npx","-y","@warlockcode/wartools-ai@0.1.4",*args],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,cwd="/tmp/demo")
    def rpc(i,m,params=None):
        p.stdin.write(json.dumps({"jsonrpc":"2.0","id":i,"method":m,"params":params or {}})+"\n"); p.stdin.flush()
        return json.loads(p.stdout.readline())
    rpc(0,"initialize",{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"demo","version":"0"}})
    out=[]
    for i,(m,params) in enumerate(calls,1):
        out.append(rpc(i,m,params))
    p.kill(); return out
def env(r): return json.loads(r["result"]["content"][0]["text"])
a=session(["--preset","minimal"],[("tools/list",{}),("tools/call",{"name":"time.now","arguments":{"timezone":"Asia/Tokyo"}}),("tools/call",{"name":"fs.read_file","arguments":{"path":"notes.txt"}})])
names=[t["name"] for t in a[0]["result"]["tools"]]
now=env(a[1]); dis=env(a[2])
b=session(["--preset","minimal","--enable","fs.read_file","--fs-root","/tmp/demo/ws"],[("tools/call",{"name":"fs.read_file","arguments":{"relativePath":"notes.txt"}})])
fr=env(b[0])
json.dump({"names":names,"now":{"iso":now["data"]["iso"],"weekday":now["data"]["weekday"],"timezone":now["data"]["timezone"]},"disabled":{"code":dis["error"]["code"],"message":dis["error"]["message"]},"read":fr},open("cap.json","w"),indent=1)
print(json.dumps(json.load(open("cap.json")),indent=1)[:900])
