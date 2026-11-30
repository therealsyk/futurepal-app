const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch();
  const p=await b.newPage();
  await p.goto('http://localhost:5173/contas',{waitUntil:'networkidle'});
  const err=await p.$('.vite-error-overlay');
  if(err){ console.log('VITE ERROR OVERLAY PRESENT'); await b.close(); return; }
  const body = await p.evaluate(()=>document.body.innerText.slice(0,500));
  console.log('Body:', body);
  // Try clicking "New account" button
  const newBtn = await p.$('.btn-primary, .new-btn, [data-testid=new-account]');
  if(newBtn){
    await newBtn.click();
    await p.waitForTimeout(500);
    const segs = await p.evaluate(()=>Array.from(document.querySelectorAll('.seg')).map(s=>s.innerText.trim()));
    console.log('Wizard segments:', JSON.stringify(segs));
    const hasEmerg = await p.evaluate(()=>document.body.innerText.includes('Emergence'));
    console.log('Has Emergencia tab:', hasEmerg);
  } else {
    console.log('No new-account button found');
  }
  await b.close();
})().catch(e=>console.log('ERR',e.message));
