  await p.click("#close");
  await p.click("#groups");
  await p.fill("#groupName","生物课");
  await p.locator('#groupWorks input[value="'+id+'"]').check();
  const saveGroup=async()=>{
    const [resp]=await Promise.all([p.waitForResponse(r=>r.url().includes("/api/groups")&&r.request().method()==="POST"),p.click("#groupSave")]);
    const result=await resp.json();assert(resp.ok(),JSON.stringify(result));
    await p.waitForSelector('#groupPanel[aria-busy="false"]');
    await p.waitForFunction(()=>document.querySelector("#groupImage").naturalWidth>0);
    return result
  };
  const group=await saveGroup();
  const details=async(url=group.url)=>(await fetch(url+"/catalog")).json();
  assert.equal((await details()).cards.length,0);
  assert.equal((await fetch(base+"/g/missing/catalog")).status,404);
  assert.equal((await fetch(studio+"api/groups")).status,401);
  assert.equal((await fetch(base+"/api/groups")).status,404);
  assert.equal(await p.locator("#groupOpen").getAttribute("href"),group.url);
  const png=await (await p.request.get(await p.locator("#groupDownload").evaluate(a=>a.href))).body();
  assert.equal(png.toString("ascii",1,4),"PNG");
  console.log("PASS create, unpublished, QR, admin boundary");
