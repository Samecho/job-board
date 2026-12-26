// Public directories that require client-side rendering. One disposable context, no user profile.
const { chromium } = require('../frontend/node_modules/playwright-core');
const assert = require('node:assert/strict');

async function cse(page) {
  await page.goto('https://careers.cse-cst.gc.ca/en/careers-carrieres/students-etudiants/opportunities/',
                  {waitUntil:'domcontentloaded'});
  const table = page.locator('astro-island:not([ssr]) #searchTable');
  await table.waitFor();
  await page.locator('select[name=searchTable_length]').selectOption('100');
  await page.waitForFunction(() => {
    const total = document.body.innerText.match(/Showing 1 to (\d+) of (\d+) entries/);
    return total && total[1] === total[2];
  });
  return table.locator('tbody a[href]').evaluateAll(links => links.map(a => ({
    id:a.getAttribute('href'), title:a.innerText.trim(), location:'', url:a.href
  })));
}

async function xanadu(page) {
  const base = 'https://xanadu.careers.hibob.com';
  const feed = page.waitForResponse(base + '/api/job-ad');
  await page.goto(base + '/jobs', {waitUntil:'domcontentloaded'});
  const rows = (await (await feed).json()).jobAdDetails;
  await page.waitForFunction(n=>Number(document.body.innerText.match(/Total:\s*(\d+)/)?.[1])===n,rows.length);
  return rows.map(r => ({id:r.id, title:r.title, location:[r.site,r.country].filter(Boolean).join(', '),
                         url:base + '/jobs/' + r.id}));
}

async function zhipu(page) {
  const base = 'https://app.mokahr.com/campus-recruitment/zphz/148984';
  await page.goto(base + '#/jobs', {waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>/[1-9]\d*\s*结果/.test(document.body.innerText));
  const total = Number((await page.locator('body').innerText()).match(/(\d+)\s*结果/)[1]);
  const entries = page.locator('a[href*="#/job/"]').filter({hasText:'发布于'});
  const jobs = [];
  for (let n=1; jobs.length<total && n<=80; n++) {
    if(n>1) {
      const first = await entries.first().getAttribute('href');
      await page.locator('button[data-page="'+n+'"]').click();
      await page.waitForFunction(old => ![...document.querySelectorAll('a[href*="#/job/"]')]
        .some(a => a.innerText.includes('发布于') && a.getAttribute('href')===old),first);
    }
    await entries.first().waitFor();
    const batch = await entries.evaluateAll(links=>links.map(a=>({url:a.href,text:a.innerText})));
    for(const {url,text} of batch) {
      assert(url.startsWith(base+'#/job/'));
      const title = text.split('发布于')[0].replace(/^急\s*/,'').trim();
      jobs.push({url,id:url.split('/').pop(),location:'',title:title+
        (!title.includes('实习') && /\n实习\n/.test(text)?' (Internship)':'')});
    }
  }
  assert.equal(jobs.length,total);
  return jobs;
}

async function alibaba(page) {
  const base = 'https://campus-talent.alibaba.com';
  const fetchPage = async (locator, n) => {
    const [r] = await Promise.all([
      page.waitForResponse(r => r.url().startsWith(base+'/position/search?') &&
        r.request().postDataJSON().pageIndex === n), locator.click()
    ]);
    const data = await r.json();
    assert(data.success, 'position list unavailable');
    assert.equal(Number(data.content.currentPage), n, 'unexpected page');
    return data.content;
  };
  await page.goto(base+'/campus/index',{waitUntil:'domcontentloaded'});
  await page.getByText('职位',{exact:true}).first().click();
  await page.locator('a[href*="/campus/position/"]').first().waitFor();
  await page.getByText('阿里巴巴日常实习生',{exact:true}).first().waitFor();
  // The landing page fires two graduate searches before the internship filter is ready.
  await page.waitForTimeout(1200);
  const labels = (await page.locator('body').innerText()).split('\n').map(v=>v.trim()).filter(v=>/^阿里巴巴.*实习生$/.test(v));
  assert(labels.length>=2,'missing campus categories');
  const jobs = new Map();
  for (const label of new Set(labels)) {
    const ids = new Set();
    let result = await fetchPage(page.getByText(label,{exact:true}).first(),1);
    const total=Number(result.totalCount);
    for (let n=1; n<=100; n++) {
      assert.equal(Number(result.totalCount),total,'total changed for '+label);
      for(const j of result.datas) {
        const id = String(j.id);
        ids.add(id);
        jobs.set(id,{id,title:j.name+' ('+label+')',location:j.workLocations.join(', '),
                     url:base+'/campus/position/'+id});
      }
      if(ids.size===total) break;
      assert(result.datas.length && n*Number(result.pageSize)<total,'missing or overlapping job cards');
      await page.waitForTimeout(650);
      const next=page.locator('span.next-btn-helper').filter({hasText:new RegExp('^'+(n+1)+'$')});
      result=await fetchPage(next.first(),n+1);
    }
    assert.equal(ids.size,total,'count mismatch '+ids.size+'/'+total+' for '+label);
  }
  return [...jobs.values()];
}

(async()=>{
  const fn={cse,xanadu,zhipu,alibaba}[process.argv[2]];
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({acceptDownloads:false,permissions:[]});
    page.setDefaultTimeout(30000);
    await page.route('**/*', r=>['image','font','media'].includes(r.request().resourceType()) ?
      r.abort() : r.continue());
    process.stdout.write(JSON.stringify(await fn(page)));
  } finally {await browser.close();}
})().catch(e=>{console.error(e.message.split('\n')[0].split('?')[0].slice(0,100));process.exitCode=1;});
