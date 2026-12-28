// The Windows check: clicks through the real VaultAudio window (over its debugging port) and measures CPU and memory.
const {execSync}=require('child_process'),fs=require('fs');
const ps=c=>execSync('powershell -NoProfile -Command -',{input:c+'\n',encoding:'utf8'}).trim();
// CPU of VaultAudio and its web part together, as a share of the whole PC, and the memory only they use.
const use=(name,secs)=>{const t=()=>JSON.parse(ps(`$p=Get-CimInstance Win32_Process;$m=($p|?{$_.Name -eq 'VaultAudio.exe'}).ProcessId;$k=@($m);do{$n=$k.Count;$k+=@($p|?{$k -contains $_.ParentProcessId -and $k -notcontains $_.ProcessId}|%{$_.ProcessId})}while($k.Count -gt $n);$q=$k|%{Get-Process -Id $_ -ErrorAction SilentlyContinue};@{cpu=($q|Measure-Object -Property CPU -Sum).Sum;mem=($q|Measure-Object -Property PrivateMemorySize64 -Sum).Sum/1MB;ws=(Get-Process -Id $m).WorkingSet64/1MB;n=$q.Count;h=(Get-Process -Id $m).HandleCount;at=(Get-Date).Ticks/1e7}|ConvertTo-Json -Compress`));
 const a=t();execSync(`powershell -NoProfile -Command Start-Sleep ${secs}`);const b=t(),cores=require('os').cpus().length;const cpu=(b.cpu-a.cpu)/(b.at-a.at)*100;
 console.log(`${name.padEnd(34)} ${cpu.toFixed(2).padStart(6)} % of one core (${(cpu/cores).toFixed(2)} % of this ${cores}-core PC), memory ${b.mem.toFixed(0)} MB in ${b.n} processes, handles ${b.h}`);return b};
module.exports={use,ps};
if(require.main===module)(async()=>{const mode=process.argv[2],out='shots/';fs.mkdirSync(out,{recursive:true});
 if(mode==='use')return use(process.argv[3],+process.argv[4]||10);
 const {chromium}=require('playwright');let b;for(let i=0;i<30&&!b;i++)b=await chromium.connectOverCDP('http://127.0.0.1:9222').catch(()=>new Promise(r=>setTimeout(r,500)));if(!b){console.log('FAIL no window');process.exit(1)}
 let bad=0;const ok=(n,c)=>{if(!c)bad++;console.log(c?'ok  ':'FAIL',n)},page=()=>b.contexts().flatMap(c=>c.pages());let p;for(let i=0;i<30&&!p;i++){p=page().find(p=>p.url().includes('va.localhost')&&!p.url().includes('?pop'));if(!p)await new Promise(r=>setTimeout(r,300))}p.setDefaultTimeout(5000);const errs=[];p.on('pageerror',e=>errs.push(e.message));
 const sh=n=>p.screenshot({path:out+n+'.png'}).catch(e=>console.log('no picture',n)),wait=ms=>p.waitForTimeout(ms),saved=()=>JSON.parse(fs.readFileSync(process.env.VAULTAUDIO_DATA+'/settings.json'));
 await wait(1500);
 if(await p.locator('#hi[open]').count()){await sh('1 first time');await p.click('#hiN');await wait(500);await sh('2 devices');console.log('devices',await p.locator('#hi select').evaluateAll(e=>e.map(e=>[...e.options].map(o=>o.text))));await p.click('#hiN');await wait(300);await sh('3 apps');await p.click('#hiF');await wait(1200);ok('guide is remembered',saved().ready)}
 await wait(1500);await sh('4 mixer');console.log('apps',await p.locator('#desk .t strong').allInnerTexts(),'|',await p.locator('#hN').innerText());
 ok('an app is listed',await p.locator('#desk .ln').count()>1);
 use('window open, Mixer',8);
 await p.click('nav button:nth-child(3)');await wait(800);ok('mic works: '+await p.locator('#vS').innerText()+', '+await p.locator('#vD').innerText(),(await p.locator('#vS').innerText())==='Your mic is working');
 await p.locator('#vPre button').nth(1).click();await p.click('#vMore');await wait(1500);await sh('5 voice');use('Voice, full EQ moving',8);
 await wait(300);ok('EQ saved',saved().engine.voice.eq.length===5);
 await p.click('#vTabs button:nth-child(2)');await p.locator('#cPre button').nth(3).click();await wait(2500);await sh('6 clean up');use('Clean up, Strong',8);
 await p.click('#vTabs button:nth-child(3)');await wait(300);const names=await p.locator('#fxs button span').allInnerTexts();ok('27 effects',names.length===27);
 for(const n of names){await p.click(`#fxs button[data-k="${n}"]`);await p.click('#fxOne .main');await wait(130)}
 await wait(900);ok('last effect is on: '+saved().engine.fx?.name,saved().engine.fx?.name===names.at(-1));await sh('7 effects');use('Effects, one on',6);await p.click('#fxOne .main');
 await p.click('#test');await wait(700);ok('test records',/Say/.test(await p.locator('#test').innerText()));await wait(3200);ok('test plays back',/Playing/.test(await p.locator('#test').innerText()));await wait(3600);ok('test is done',/Record/.test(await p.locator('#test').innerText()));
 await p.click('#hear');await wait(1500);use('Hear myself on',5);await p.click('#hear');
 await p.click('nav button:nth-child(2)');await wait(400);const main=p.locator('#mMain .s'),bx=await main.boundingBox();await p.mouse.click(bx.x+bx.width*.4,bx.y+16);await wait(1800);ok('volume stays where I put it: '+await p.locator('#mMain .num').innerText(),Math.abs(+await p.locator('#mMain .num').innerText()-40)<=1);
 const app=p.locator('#desk .ln').nth(1);await app.locator('.mu').click();await wait(2200);ok('app stays muted',(await app.locator('.num').innerText())==='Muted');await app.locator('.mu').click();
 await p.click('nav button:nth-child(4)');await wait(500);await p.click('#hTest');await wait(500);await sh('8 headphones');await wait(3000);
 await p.click('nav button:last-child');for(const[i,n]of['devices','hotkeys','app','driver'].entries()){await p.click(`#sTabs button:nth-child(${i+1})`);await wait(500);await sh('9 settings '+n)}
 ok('driver: '+await p.locator('#drvS').innerText(),/working/.test(await p.locator('#drvS').innerText()));
 await p.click('#sTabs button:nth-child(3)');await p.click('#sRun');await wait(500);ok('starts with Windows',/hidden/.test(ps("(Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run).VaultAudio")));await p.click('#sRun');
 await p.click('#sSave');await wait(500);console.log('save:',await p.locator('#toast').innerText());
 // the real hotkeys
 const press=k=>ps(`Add-Type -AssemblyName System.Windows.Forms;[System.Windows.Forms.SendKeys]::SendWait('{${k}}')`);
 press('F9');await wait(1300);ok('F9 mutes the mic',saved().engine.muted===true);press('F9');await wait(1300);ok('F9 again brings it back',saved().engine.muted===false);
 press('F8');await wait(2500);const pop=page().find(p=>p.url().includes('?pop'));ok('F8 opens the pop-up',!!pop);if(pop){await pop.screenshot({path:out+'10 pop-up.png'}).catch(()=>{})}
 if(pop){await pop.evaluate(()=>send('close')).catch(()=>{});await wait(800)}ok('only one menu',await p.locator('nav button').count()===5);
 const f=(process.env.USERPROFILE||'')+'/Documents/VaultAudio backup.json';await p.click('nav button:nth-child(3)');await p.click('#vTabs button:nth-child(1)');await p.locator('#vPre button').nth(4).click();await wait(1200);const was=saved().ui.vp;
 await p.click('nav button:last-child');await p.click('#sTabs button:nth-child(3)');await p.setInputFiles('#sFile',f);await wait(2500);ok('backup loads: '+was+' -> '+saved().ui.vp,was==='Warm'&&saved().ui.vp==='Radio');
 await p.click('nav button:last-child');await p.click('#sTabs button:nth-child(3)');await p.click('#sReset');await p.click('#sReset');await wait(2500);ok('start over shows the guide again',await p.locator('#hi[open]').count()===1&&!saved().ready);
 console.log('page errors',errs);ps("(Get-Process VaultAudio|select -First 1).CloseMainWindow()");await new Promise(r=>setTimeout(r,4000));use('window closed again',8);process.exit(bad||errs.length?1:0)})().catch(e=>{console.log('FAIL',e.message);process.exit(1)});
