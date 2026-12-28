// Isolated fixtures: no real account, email, inventory or cloud writes.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3112';
const evidence = path.resolve('node_modules/.tools/evidence');
async function run(browser, width) {
 const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
 const page = await context.newPage(); const errors = []; page.on('pageerror',e=>errors.push(e.message));
 const user = { id:'d1000000-0000-4000-8000-000000000001', email:'orders@example.invalid', aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{} };
 const token=['e30',Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'test'].join('.');
 await context.addInitScript(({user,token})=>localStorage.setItem('sb-spool-test-auth-token',JSON.stringify({access_token:token,refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user})),{user,token});
 let saved=null; const requests=[];
 const existingHistory=width===390 ? ['CRC','USD'].map((currency,index)=>({id:`old-${index}`,roll_id:null,supplier_id:'supplier-test',supplier_name:'Test Shop',brand:'Bambu Lab',material:'PLA',product_line:'PLA Basic',color_name:`Historical ${currency}`,color_hex:'#20684d',quantity_g:1000,package_type:'refill',total_price:currency==='CRC'?10000:20,spool_cost:0,filament_cost:currency==='CRC'?10000:20,currency,purchased_at:'2026-09-01'})) : [];
 await context.route('**/*', async route=>{
  const request=route.request(), url=new URL(request.url()), name=url.pathname.split('/').pop();
  if(url.origin===new URL(base).origin) {
   if(url.pathname==='/api/supabase-config') return route.fulfill({json:{url:'https://spool-test.supabase.co',publishableKey:'sb_publishable_test'}});
   return route.continue();
  }
  if(url.origin!=='https://spool-test.supabase.co') return route.abort();
  let result=[];
  if(url.pathname==='/auth/v1/user') result=user;
  else if(name==='user_profiles') result={user_id:user.id,base_currency:'CRC',display_name:'Orders test'};
  else if(name==='get_tester_first_visit') result={status:'active'};
  else if(name==='filament_rolls') result=saved?.rolls||[];
  else if(name==='purchase_history') result=[...existingHistory,...(saved?.purchases||[])];
  else if(name==='purchase_orders') result=saved?[saved.order]:[];
  else if(name==='purchase_order_items') result=saved?.items||[];
  else if(name==='suppliers') result=saved?.suppliers||[];
  else if(name==='create_purchase_order_v3') {
   const payload=request.postDataJSON(); requests.push(payload);
   await new Promise(resolve=>setTimeout(resolve,250));
   if(!saved) {
    const p=payload.p_order, lines=p.new_rolls;
    assert.equal(lines.length,2); assert.deepEqual(p.purchase_ids,[]); assert.equal(lines[0].location,'Gaveta 1');
    const purchases=lines.map((l,i)=>({id:`purchase-${i}`,roll_id:`roll-${i}`,supplier_id:'supplier-test',supplier_name:p.supplier_name,
      brand:l.brand,material:l.material,product_line:l.product_line,color_name:l.color_name,color_hex:l.color_hex,
      quantity_g:l.quantity_g,package_type:l.package_type,total_price:l.total_price,spool_cost:l.spool_cost,
      filament_cost:l.total_price-l.spool_cost,currency:p.currency,purchased_at:p.purchased_at}));
    const rolls=purchases.map((v,i)=>({id:v.roll_id,brand:v.brand,material:v.material,product_line:v.product_line,color_name:v.color_name,color_hex:v.color_hex,
      initial_weight_g:v.quantity_g,available_weight_g:v.quantity_g,low_threshold_g:200,status:'new',currency:v.currency,price_amount:v.total_price,
      supplier_id:v.supplier_id,package_type:v.package_type,spool_id:null,spool_cost_amount:v.spool_cost,filament_cost_amount:v.filament_cost,
      purchase_date:p.purchased_at,location:lines[i].location,qr_payload:null,nfc_tag_id:null}));
    const order={id:'order-test',request_id:payload.p_request_id,supplier_id:'supplier-test',supplier_name:p.supplier_name,purchased_at:p.purchased_at,
      currency:p.currency,subtotal_amount:24000,shipping_amount:p.shipping_amount,other_charges_amount:0,total_amount:27000,allocation_method:p.allocation_method,cost_confidence:p.cost_confidence};
    const items=purchases.map((v,i)=>({...v,id:`item-${i}`,purchase_history_id:v.id,order_id:order.id,base_amount:v.total_price,filament_base_cost:v.filament_cost,
      allocated_shipping:1500,allocated_other_charges:0,landed_total:v.total_price+1500,filament_landed_cost:v.filament_cost+1500,cost_confidence:'actual'}));
    saved={order,items,rolls,purchases,suppliers:[{id:'supplier-test',name:p.supplier_name,website_url:null,notes:null}],payment:null,replayed:false};
    return route.fulfill({status:503,json:{message:'Simulated lost response after commit'}});
   }
   assert.equal(payload.p_request_id,requests[0].p_request_id,'editing an uncertain order must not create another operation');
   if (JSON.stringify(payload.p_order)!==JSON.stringify(requests[0].p_order)) return route.fulfill({status:400,json:{message:'La operacion ya existe con datos diferentes'}});
   result={...saved,replayed:true};
  }
  return route.fulfill({json:result});
 });
 await page.goto(base);
 await page.getByRole('button',{name:/Perfil.*orders@example/}).waitFor();
 await page.getByRole('button',{name:'Compras',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Mis compras',exact:true});
 const newOrder=modal.getByRole('button',{name:'Nueva orden'});
 assert.equal(await newOrder.isEnabled(),true,'must allow a first order without existing purchases');
 await newOrder.click();
 await modal.getByLabel('Proveedor de la orden').fill('Test Shop');
 async function addLine(color,price,spooled=false) {
  await modal.getByRole('button',{name:'Agregar filamento',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Agregar filamento a la compra',exact:true});
  await editor.getByRole('button',{name:'Incluir en la compra'}).click();
  assert.equal(await editor.isVisible(),true,'incomplete line must stay in the editor');
  await editor.getByLabel('Nombre del color').fill(color);
  await editor.getByLabel('Precio por rollo (CRC)').fill(price);
  if(spooled) { await editor.getByLabel('Presentación').selectOption('spooled'); await editor.getByLabel('Costo del spool incluido (CRC)').fill('1000'); }
  const sizes=await editor.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));
  assert.ok(sizes.scroll<=sizes.width+1,'editor must fit the viewport');
  await editor.getByRole('button',{name:'Incluir en la compra'}).click();
  await modal.waitFor();
  assert.equal(await modal.getByLabel('Proveedor de la orden').inputValue(),'Test Shop');
 }
 await addLine('Test Matte','11500');
 await addLine('Test Silk','12500',true);
 if(width===390) {
  const summary=modal.locator('.purchase-existing > summary');
  await summary.focus(); await page.keyboard.press('Enter');
  const candidates=modal.locator('.purchase-candidate-list');
  await candidates.locator('label').filter({hasText:'Historical CRC'}).getByRole('checkbox').check();
  assert.equal(await modal.locator('.purchase-draft-lines > li').count(),3);
  assert.equal(await candidates.locator('label').filter({hasText:'Historical USD'}).getByRole('checkbox').isDisabled(),true,'cannot group different currencies');
  await modal.getByRole('button',{name:'Quitar línea 1: Historical CRC',exact:true}).click();
  assert.equal(await modal.locator('.purchase-draft-lines > li').count(),2);
  await summary.click();
 }
 // Cancel a partial line: no blank row and no premature write.
 await modal.getByRole('button',{name:'Agregar filamento',exact:true}).click();
 await page.getByRole('dialog',{name:'Agregar filamento a la compra'}).getByLabel('Nombre del color').fill('Descartado');
 await page.keyboard.press('Escape');
 assert.equal(await modal.locator('.purchase-draft-lines > li').count(),2);
 await addLine('Extra 1','1000'); await addLine('Extra 2','1500');
 assert.equal(await modal.locator('.purchase-draft-lines > li').count(),4);
 assert.equal(await modal.getByLabel('Nombre del color').count(),0,'included lines must not leave expanded forms');
 await modal.getByLabel('Envío / express').fill('3000');
 await modal.getByRole('heading',{name:'Partidas de la compra'}).scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(evidence,`order-new-draft-${width}.png`)});
 const dimensions=await modal.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));
 assert.ok(dimensions.scroll<=dimensions.width+1,'no horizontal overflow');
 if(width===1280) {
  const steps=await modal.locator('.purchase-order-step').evaluateAll(elements=>elements.map(e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width})));
  assert.ok(steps[1].left>=steps[0].right,'desktop must use both columns, not half the modal');
 }
 await modal.getByRole('button',{name:'Quitar línea 4: Extra 2',exact:true}).click();
 await modal.getByRole('button',{name:'Quitar línea 3: Extra 1',exact:true}).click();
 await modal.getByRole('button',{name:'Editar línea 1: Test Matte',exact:true}).click();
 let editor=page.getByRole('dialog',{name:'Editar filamento de la compra',exact:true});
 await editor.getByLabel('Nombre del color').fill('Cambio cancelado');
 await editor.getByRole('button',{name:'Cancelar',exact:true}).click();
 await modal.getByRole('button',{name:'Editar línea 1: Test Matte',exact:true}).click();
 editor=page.getByRole('dialog',{name:'Editar filamento de la compra',exact:true});
 assert.equal(await editor.getByLabel('Nombre del color').inputValue(),'Test Matte');
 await editor.getByLabel('Ubicación (opcional)').fill('Gaveta 1');
 await editor.getByRole('button',{name:'Actualizar línea',exact:true}).click();
 assert.equal(requests.length,0,'including, editing and removing draft lines must not write inventory');
 assert.equal(await modal.getByRole('heading',{name:'Partidas de la compra'}).evaluate(e=>e===document.activeElement),true,'return focus to the line list');
 await modal.getByRole('button',{name:'Guardar orden',exact:true}).click();
 await modal.getByRole('button',{name:'Guardando orden completa…'}).waitFor();
 assert.equal(await modal.getByRole('button',{name:'Cerrar ventana'}).isDisabled(),true);
 await modal.getByRole('alert').filter({hasText:'No pudimos confirmar'}).waitFor();
 assert.match(await modal.locator('.purchase-draft-lines').innerText(),/Test Matte/);
 assert.equal(requests.length,1);
 // Uncertain result: the draft is frozen and only the stored original can be retried.
 assert.equal(await modal.getByRole('button',{name:'Editar línea 1: Test Matte',exact:true}).isDisabled(),true,'an uncertain draft cannot be edited');
 assert.equal(await modal.getByRole('button',{name:'Guardar orden',exact:true}).isDisabled(),true,'an uncertain draft cannot be re-sent with other data');
 await modal.locator('.purchase-pending').getByRole('button',{name:'Reintentar guardado'}).click();
 await modal.getByRole('status').filter({hasText:'Orden guardada'}).waitFor();
 assert.equal(requests.length,2);
 assert.equal(await modal.locator('.purchase-draft-lines > li').count(),0);
 assert.equal(await modal.locator('.purchase-invoice-card').count(),1);
 await modal.getByRole('button',{name:/Ver líneas de compra/}).click();
 const detail=page.getByRole('dialog',{name:'Detalle de compra',exact:true});
 await detail.getByRole('heading',{name:/Test Matte/}).waitFor();
 await page.screenshot({path:path.join(evidence,`order-new-saved-${width}.png`)});
 await detail.getByRole('button',{name:'Cerrar ventana'}).click();
 await page.getByRole('button',{name:'Inventario',exact:true}).click();
 await page.getByRole('button',{name:/Test Matte.*1000 g/}).waitFor();
 await page.reload();
 await page.getByRole('button',{name:'Inventario',exact:true}).click();
 await page.getByRole('button',{name:/Test Silk.*1000 g/}).waitFor();
 assert.deepEqual(errors,[]);
 console.log(`PASS ${width}px: four compact draft lines, editor validation/cancel/edit/removal, first order with two new rolls, response lost/retry, invoice, inventory and reload`);
 await context.close();
}
// SIP-01a · known filament + quantities, lost response, reload, account switch and exact retry.
async function runMultiUnit(browser, width) {
 const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
 const page = await context.newPage(); const errors = []; page.on('pageerror',e=>errors.push(e.message));
 const users = {
  a: { id:'d1000000-0000-4000-8000-0000000000a1', email:'multi-a@example.invalid', aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{} },
  b: { id:'d1000000-0000-4000-8000-0000000000b2', email:'multi-b@example.invalid', aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{} }
 };
 const session = user => { const token=['e30',Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'test'].join('.');
  return {access_token:token,refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user}; };
 // Keep whichever account the test switched to across reloads.
 await context.addInitScript(value=>{ if(!localStorage.getItem('sb-spool-test-auth-token')) localStorage.setItem('sb-spool-test-auth-token',JSON.stringify(value)); }, session(users.a));
 const switchTo = async user => { await page.evaluate(value=>localStorage.setItem('sb-spool-test-auth-token',JSON.stringify(value)), session(user)); await page.reload(); await page.getByRole('button',{name:new RegExp(`Perfil.*${user.email}`)}).waitFor(); };
 const commitBeforeLoss = width !== 390; // 390 px: the request never reached the database.
 const history = [{id:'hist-pink',roll_id:null,supplier_id:'supplier-a',supplier_name:'Shop A',brand:'Bambu Lab',material:'PLA',product_line:'PLA Basic',color_name:'Sakura Pink',color_hex:'#F2A7C3',quantity_g:1000,package_type:'refill',total_price:11500,spool_cost:0,filament_cost:11500,currency:'CRC',purchased_at:'2026-11-01'}];
 // A roll recorded without a commercial line (stored as null) and without a purchase record.
 const legacyRoll={id:'roll-legacy',brand:'Elegoo',material:'PETG',product_line:null,color_name:'Ocean Blue',color_hex:'#1f6fb2',initial_weight_g:1000,available_weight_g:0,low_threshold_g:200,status:'empty',currency:'CRC',price_amount:null,
  supplier_id:null,package_type:'refill',spool_id:null,spool_cost_amount:0,filament_cost_amount:null,purchase_date:null,location:null,qr_payload:null,nfc_tag_id:null};
 let saved=null; const requests=[];
 const build = payload => {
  const p=payload.p_order, lines=p.new_rolls;
  const purchases=lines.map(l=>({id:`purchase-${l.line_id}`,roll_id:`roll-${l.line_id}`,supplier_id:'supplier-multi',supplier_name:p.supplier_name,brand:l.brand,material:l.material,product_line:l.product_line,color_name:l.color_name,color_hex:l.color_hex,
    quantity_g:l.quantity_g,package_type:l.package_type,total_price:l.total_price,spool_cost:l.spool_cost,filament_cost:l.total_price-l.spool_cost,currency:p.currency,purchased_at:p.purchased_at}));
  const rolls=purchases.map((v,i)=>({id:v.roll_id,brand:v.brand,material:v.material,product_line:v.product_line,color_name:v.color_name,color_hex:v.color_hex,initial_weight_g:v.quantity_g,available_weight_g:v.quantity_g,low_threshold_g:200,status:'new',currency:v.currency,price_amount:v.total_price,
    supplier_id:v.supplier_id,package_type:v.package_type,spool_id:null,spool_cost_amount:v.spool_cost,filament_cost_amount:v.filament_cost,purchase_date:p.purchased_at,location:lines[i].location||null,qr_payload:null,nfc_tag_id:null}));
  const subtotal=purchases.reduce((sum,v)=>sum+v.total_price,0), share=p.shipping_amount/lines.length;
  const order={id:'order-multi',request_id:payload.p_request_id,supplier_id:'supplier-multi',supplier_name:p.supplier_name,purchased_at:p.purchased_at,currency:p.currency,subtotal_amount:subtotal,shipping_amount:p.shipping_amount,other_charges_amount:0,total_amount:subtotal+p.shipping_amount,allocation_method:p.allocation_method,cost_confidence:p.cost_confidence};
  const items=purchases.map((v,i)=>({...v,id:`item-${i}`,purchase_history_id:v.id,order_id:order.id,base_amount:v.total_price,filament_base_cost:v.filament_cost,allocated_shipping:share,allocated_other_charges:0,landed_total:v.total_price+share,filament_landed_cost:v.filament_cost+share,cost_confidence:'actual'}));
  return {order,items,rolls,purchases,suppliers:[{id:'supplier-multi',name:p.supplier_name,website_url:null,notes:null}],payment:null,replayed:false};
 };
 await context.route('**/*', async route=>{
  const request=route.request(), url=new URL(request.url()), name=url.pathname.split('/').pop();
  if(url.origin===new URL(base).origin) {
   if(url.pathname==='/api/supabase-config') return route.fulfill({json:{url:'https://spool-test.supabase.co',publishableKey:'sb_publishable_test'}});
   return route.continue();
  }
  if(url.origin!=='https://spool-test.supabase.co') return route.abort();
  const bearer=(request.headers().authorization||'').split(' ')[1]||'';
  let sub=''; try { sub=JSON.parse(Buffer.from(bearer.split('.')[1]||'','base64url').toString()).sub; } catch {}
  const user=sub===users.b.id?users.b:users.a, own=user===users.a;
  let result=[];
  if(url.pathname==='/auth/v1/user') result=user;
  else if(name==='user_profiles') result={user_id:user.id,base_currency:'CRC',display_name:own?'Cuenta A':'Cuenta B'};
  else if(name==='get_tester_first_visit') result={status:'active'};
  else if(name==='filament_rolls') result=own?[legacyRoll,...(saved?.rolls||[])]:[];
  else if(name==='purchase_history') result=own?[...history,...(saved?.purchases||[])]:[];
  else if(name==='purchase_orders') result=own&&saved?[saved.order]:[];
  else if(name==='purchase_order_items') result=own?saved?.items||[]:[];
  else if(name==='suppliers') result=own?saved?.suppliers||[]:[];
  else if(name==='create_purchase_order_v3') {
   assert.equal(own,true,'account B must never send account A\'s pending order');
   const payload=request.postDataJSON(); requests.push(payload);
   await new Promise(resolve=>setTimeout(resolve,250));
   if(requests.length===1) {
    const p=payload.p_order, lines=p.new_rolls;
    assert.equal(lines.length,5,'3 + 2 rolls are expanded into five physical units');
    assert.equal(new Set(lines.map(l=>l.line_id)).size,5,'every physical unit has its own stable ID');
    const pink=lines.filter(l=>l.color_name==='Sakura Pink'), black=lines.filter(l=>l.color_name==='Black');
    assert.equal(pink.length,3); assert.equal(black.length,2);
    for(const l of pink) { assert.equal(l.color_hex,'#F2A7C3'); assert.equal(l.brand,'Bambu Lab'); assert.equal(l.product_line,'PLA Basic'); assert.equal(l.total_price,12000,'price per roll, never the historical 11500'); assert.equal(l.quantity_g,1000); }
    for(const l of black) { assert.equal(l.total_price,11500); assert.equal(l.color_hex,'#000000'); }
    assert.deepEqual(Object.keys(p.manual_allocations).sort(),lines.map(l=>l.line_id).sort());
    assert.equal(Object.values(p.manual_allocations).reduce((sum,v)=>sum+v.shipping,0),1000);
    if(commitBeforeLoss) saved=build(payload);
    return route.fulfill({status:503,json:{message:'Simulated lost response'}});
   }
   assert.equal(payload.p_request_id,requests[0].p_request_id,'a retry after reload reuses the same operation');
   assert.deepEqual(payload.p_order,requests[0].p_order,'a retry after reload sends the identical payload');
   if(!saved) { saved=build(payload); result=saved; } else result={...saved,replayed:true};
  }
  return route.fulfill({json:result});
 });
 const pendingKey = user => `proper-purchase-order-pending:${user.id}`;
 const readPending = user => page.evaluate(key=>sessionStorage.getItem(key),pendingKey(user));
 await page.goto(base);
 await page.getByRole('button',{name:new RegExp(`Perfil.*${users.a.email}`)}).waitFor();
 await page.getByRole('button',{name:'Compras',exact:true}).click();
 let modal=page.getByRole('dialog',{name:'Mis compras',exact:true});
 await modal.getByRole('button',{name:'Nueva orden'}).click();
 await modal.getByLabel('Proveedor de la orden').fill('Multi Shop');

 // Known filament: identity + HEX recovered, historical price only shown as reference.
 await modal.getByRole('button',{name:'Agregar filamento',exact:true}).click();
 let editor=page.getByRole('dialog',{name:'Agregar filamento a la compra',exact:true});
 await editor.getByLabel('Buscar filamento conocido').fill('sakura bambu');
 await editor.getByRole('button',{name:/Usar Bambu Lab PLA Basic Sakura Pink/}).click();
 // Recovered identity is shown as a compact card; the form keeps only this purchase's data.
 let card=editor.getByRole('region',{name:'Sakura Pink',exact:true});
 assert.match(await card.innerText(),/Características recuperadas[\s\S]*Bambu Lab[\s\S]*PLA[\s\S]*PLA Basic[\s\S]*#F2A7C3[\s\S]*1.?000 g c\/u/i);
 assert.equal(await editor.getByLabel('Nombre del color').count(),0,'identity fields are not asked again');
 assert.equal(await editor.getByLabel('HEX',{exact:true}).count(),0);
 assert.equal(await editor.getByLabel('Peso de filamento por rollo (g)').count(),0);
 assert.equal(await editor.getByLabel('Buscar filamento conocido').count(),0);
 for(const field of ['Cantidad de rollos','Precio por rollo (CRC)','Presentación']) await editor.getByLabel(field).waitFor();
 assert.equal(await editor.getByLabel('Precio por rollo (CRC)').inputValue(),'','historical price must not become the new cost');
 assert.match(await card.locator('.known-filament-applied').innerText(),/Última compra: .*11.?500.*Shop A.*Solo es referencia/s);
 await card.scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(evidence,`known-card-${width}.png`)});
 // "Editar características" reveals the same recovered values, editable.
 await card.getByRole('button',{name:'Editar características',exact:true}).click();
 assert.equal(await editor.getByLabel('Nombre del color').inputValue(),'Sakura Pink');
 assert.equal(await editor.getByLabel('HEX',{exact:true}).inputValue(),'#F2A7C3');
 assert.equal(await editor.getByLabel('Línea').inputValue(),'PLA Basic');
 assert.equal(await editor.getByLabel('Marca').inputValue(),'Bambu Lab');
 assert.equal(await editor.getByLabel('Peso de filamento por rollo (g)').inputValue(),'1000');
 await editor.getByLabel('Buscar filamento conocido').fill('sakura');
 await editor.getByRole('button',{name:/Usar Bambu Lab PLA Basic Sakura Pink/}).click();
 card=editor.getByRole('region',{name:'Sakura Pink',exact:true});
 await card.waitFor();
 // Mobile-style editing: clearing the field must not snap back to 1 (no "13").
 const quantityInput=editor.getByLabel('Cantidad de rollos');
 await quantityInput.click(); await quantityInput.press('ControlOrMeta+a'); await quantityInput.press('Backspace');
 assert.equal(await quantityInput.inputValue(),'');
 await quantityInput.pressSequentially('3');
 assert.equal(await quantityInput.inputValue(),'3');
 await editor.getByLabel('Precio por rollo (CRC)').fill('12000');
 assert.match(await editor.locator('.purchase-line-subtotal').innerText(),/36.?000.*3 ×/s);
 // "Cambiar filamento" clears only the identity: quantity and price typed for this purchase stay.
 await card.getByRole('button',{name:'Cambiar filamento',exact:true}).click();
 assert.equal(await editor.getByLabel('Buscar filamento conocido').evaluate(e=>e===document.activeElement),true);
 assert.equal(await editor.getByLabel('Nombre del color').inputValue(),'');
 assert.equal(await quantityInput.inputValue(),'3');
 assert.equal(await editor.getByLabel('Precio por rollo (CRC)').inputValue(),'12000');
 await editor.getByLabel('Buscar filamento conocido').fill('sakura');
 await editor.getByRole('button',{name:/Usar Bambu Lab PLA Basic Sakura Pink/}).click();
 await editor.getByRole('region',{name:'Sakura Pink',exact:true}).waitFor();
 const sizes=await editor.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));
 assert.ok(sizes.scroll<=sizes.width+1,'editor with picker must fit the viewport');
 await page.screenshot({path:path.join(evidence,`multi-unit-editor-${width}.png`)});
 await editor.getByRole('button',{name:'Incluir en la compra'}).click();

 // A new filament typed by hand, two rolls.
 await modal.getByRole('button',{name:'Agregar filamento',exact:true}).click();
 editor=page.getByRole('dialog',{name:'Agregar filamento a la compra',exact:true});
 await editor.getByLabel('Nombre del color').fill('Black');
 await editor.getByLabel('HEX',{exact:true}).fill('#000000');
 await editor.getByLabel('Cantidad de rollos').fill('2');
 await editor.getByLabel('Precio por rollo (CRC)').fill('11500');
 await editor.getByRole('button',{name:'Incluir en la compra'}).click();
 assert.equal(await modal.locator('.purchase-draft-lines > li').count(),2);
 assert.match(await modal.locator('.purchase-order-step').first().locator('.section-head').innerText(),/2 líneas · 5 rollos físicos/);
 assert.match(await modal.locator('.purchase-draft-lines > li').first().innerText(),/× 3[\s\S]*1.?000 g c\/u[\s\S]*36.?000[\s\S]*12.?000.*c\/u/);

 // Quantity edits keep earlier unit IDs: 2 → 4 → 2 must send the original two IDs.
 for(const quantity of ['4','2']) {
  await modal.getByRole('button',{name:'Editar línea 2: Black',exact:true}).click();
  editor=page.getByRole('dialog',{name:'Editar filamento de la compra',exact:true});
  await editor.getByLabel('Cantidad de rollos').fill(quantity);
  await editor.getByRole('button',{name:'Actualizar línea',exact:true}).click();
 }
 await modal.getByLabel('Envío / express').fill('1000');
 await modal.getByLabel('Método de prorrateo').selectOption('manual');
 await modal.getByLabel('Envío para Sakura Pink').fill('600');
 await modal.getByLabel('Envío para Black').fill('400');
 assert.match(await modal.locator('.allocation-preview').innerText(),/se reparte en partes iguales/);
 assert.equal(requests.length,0,'drafting multi-unit lines never writes inventory');
 await modal.locator('.allocation-preview').scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(evidence,`multi-unit-draft-${width}.png`)});
 const dimensions=await modal.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));
 assert.ok(dimensions.scroll<=dimensions.width+1,'no horizontal overflow');

 await modal.getByRole('button',{name:'Guardar orden',exact:true}).click();
 await modal.getByRole('alert').filter({hasText:'No pudimos confirmar'}).waitFor();
 assert.equal(requests.length,1);
 const firstPending=JSON.parse(await readPending(users.a));
 assert.equal(firstPending.id,requests[0].p_request_id,'the exact attempt is stored before the response');
 assert.deepEqual(firstPending.values,requests[0].p_order);

 if(commitBeforeLoss) {
  // Committed but response lost → after reload the order is loaded and the pending attempt resolves itself.
  await page.reload();
  await page.getByRole('button',{name:new RegExp(`Perfil.*${users.a.email}`)}).waitFor();
  await page.waitForFunction(key=>sessionStorage.getItem(key)===null,pendingKey(users.a));
  await page.getByRole('button',{name:'Compras',exact:true}).click();
  modal=page.getByRole('dialog',{name:'Mis compras',exact:true});
  await modal.locator('.purchase-invoice-card').first().waitFor();
  assert.equal(await modal.locator('.purchase-pending').count(),0,'no retry offered for an order that already exists');
  assert.equal(requests.length,1,'no duplicate request after reload');
 } else {
  // Not committed. Another account on the same tab sees nothing and cannot reuse it.
  await switchTo(users.b);
  await page.getByRole('button',{name:'Compras',exact:true}).click();
  modal=page.getByRole('dialog',{name:'Mis compras',exact:true});
  await modal.getByRole('button',{name:'Nueva orden'}).waitFor();
  assert.equal(await modal.locator('.purchase-pending').count(),0,'account B must not see account A\'s pending order');
  assert.equal(await readPending(users.b),null);
  assert.notEqual(await readPending(users.a),null,'account A keeps its attempt');
  // Back to A after a reload: the draft is gone but the exact attempt can be retried.
  await switchTo(users.a);
  await page.getByRole('button',{name:'Compras',exact:true}).click();
  modal=page.getByRole('dialog',{name:'Mis compras',exact:true});
  const pending=modal.locator('.purchase-pending');
  await pending.waitFor();
  assert.match(await pending.innerText(),/Hay una orden sin confirmar[\s\S]*5 rollos físicos · Multi Shop/);
  await page.screenshot({path:path.join(evidence,`multi-unit-pending-${width}.png`)});
  await pending.getByRole('button',{name:'Reintentar guardado'}).click();
  await modal.getByRole('status').filter({hasText:'Orden guardada'}).waitFor();
  assert.equal(requests.length,2);
  assert.equal(await readPending(users.a),null,'confirmed attempt is cleared');
  assert.equal(await modal.locator('.purchase-pending').count(),0);
 }
 await modal.getByRole('button',{name:/Ver líneas de compra/}).first().click();
 const detail=page.getByRole('dialog',{name:'Detalle de compra',exact:true});
 assert.equal(await detail.locator('.invoice-lines > article').count(),5,'five physical rolls, five order items');
 await page.screenshot({path:path.join(evidence,`multi-unit-saved-${width}.png`)});
 await detail.getByRole('button',{name:'Cerrar ventana'}).click();
 await page.getByRole('button',{name:'Inventario',exact:true}).click();
 await page.getByRole('button',{name:/Sakura Pink.*1000 g/}).first().waitFor();
 assert.equal(await page.getByRole('button',{name:/Sakura Pink.*1000 g/}).count(),3,'three independent Sakura Pink rolls');
 assert.equal(await page.getByRole('button',{name:/Black.*1000 g/}).count(),2,'two independent Black rolls');
 // Quick re-purchase from a roll: identity prefilled, price left for the new purchase.
 const before=requests.length;
 await page.getByRole('button',{name:/Sakura Pink.*1000 g/}).first().click();
 await page.getByRole('button',{name:'Comprar de nuevo',exact:true}).click();
 const reorder=page.getByRole('dialog',{name:'Agregar filamento a la compra',exact:true});
 await reorder.waitFor();
 const reorderCard=reorder.getByRole('region',{name:'Sakura Pink',exact:true});
 assert.match(await reorderCard.innerText(),/Bambu Lab[\s\S]*PLA Basic[\s\S]*#F2A7C3[\s\S]*1.?000 g c\/u/);
 assert.match(await reorderCard.locator('.known-filament-applied').innerText(),/Última compra: .*12.?000.*Multi Shop.*Solo es referencia/s,'latest purchase shown as reference');
 assert.equal(await reorder.getByLabel('Nombre del color').count(),0);
 assert.equal(await reorder.getByLabel('Cantidad de rollos').inputValue(),'1');
 assert.equal(await reorder.getByLabel('Precio por rollo (CRC)').inputValue(),'');
 await reorder.getByRole('button',{name:'Cancelar',exact:true}).click();
 const reorderModal=page.getByRole('dialog',{name:'Mis compras',exact:true});
 await reorderModal.getByLabel('Proveedor de la orden').waitFor();
 assert.equal(await reorderModal.locator('.purchase-draft-lines > li').count(),0,'cancelling a re-purchase changes nothing');
 // A roll recorded without a line and without purchases: nothing is invented.
 await reorderModal.getByRole('button',{name:'Cerrar ventana'}).click();
 await page.getByRole('button',{name:/Ocean Blue/}).first().click();
 await page.getByRole('button',{name:'Comprar de nuevo',exact:true}).click();
 const legacy=page.getByRole('dialog',{name:'Agregar filamento a la compra',exact:true});
 const legacyCard=legacy.getByRole('region',{name:'Ocean Blue',exact:true});
 assert.match(await legacyCard.innerText(),/Elegoo[\s\S]*PETG[\s\S]*Sin línea[\s\S]*#1F6FB2[\s\S]*1.?000 g c\/u/);
 assert.match(await legacyCard.locator('.known-filament-applied').innerText(),/Sin compra registrada/);
 await legacyCard.scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(evidence,`known-card-legacy-${width}.png`)});
 await legacyCard.getByRole('button',{name:'Editar características',exact:true}).click();
 assert.equal(await legacy.getByLabel('Línea').inputValue(),'','no invented "Genérico" line');
 await legacy.getByRole('button',{name:'Cancelar',exact:true}).click();
 assert.equal(requests.length,before);
 assert.deepEqual(errors,[]);
 console.log(`PASS ${width}px multi-unit: known filament without retyping (price not copied), 3 + 2 rolls → 5 units with stable IDs, manual split, ${commitBeforeLoss?'committed-then-lost response resolved on reload without duplicates':'uncommitted attempt survives reload and account switch, exact retry'}`);
 await context.close();
}
// SIP-01a hardening · definite rejection vs uncertain result, immutable attempt,
// other drafts / "Comprar de nuevo" while pending, and an account switch while the
// request is still in flight (in-page, through the auth BroadcastChannel).
async function runPendingSafety(browser, width) {
 const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
 const page = await context.newPage(); const errors = []; page.on('pageerror',e=>errors.push(e.message));
 const users = {
  a: { id:'d1000000-0000-4000-8000-0000000000a3', email:'safe-a@example.invalid', aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{} },
  b: { id:'d1000000-0000-4000-8000-0000000000b4', email:'safe-b@example.invalid', aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{} }
 };
 const session = user => { const token=['e30',Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'test'].join('.');
  return {access_token:token,refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user}; };
 await context.addInitScript(value=>{ if(!localStorage.getItem('sb-spool-test-auth-token')) localStorage.setItem('sb-spool-test-auth-token',JSON.stringify(value)); }, session(users.a));
 const oldRoll={id:'roll-old',brand:'Bambu Lab',material:'PLA',product_line:'PLA Matte',color_name:'Charcoal',color_hex:'#333333',initial_weight_g:1000,available_weight_g:120,low_threshold_g:200,status:'low',currency:'CRC',price_amount:11000,supplier_id:'supplier-safe',package_type:'refill',spool_id:null,spool_cost_amount:0,filament_cost_amount:11000,purchase_date:'2026-10-01',location:null,qr_payload:null,nfc_tag_id:null};
 const oldPurchase={id:'purchase-old',roll_id:'roll-old',supplier_id:'supplier-safe',supplier_name:'Safe Shop',brand:'Bambu Lab',material:'PLA',product_line:'PLA Matte',color_name:'Charcoal',color_hex:'#333333',quantity_g:1000,package_type:'refill',total_price:11000,spool_cost:0,filament_cost:11000,currency:'CRC',purchased_at:'2026-10-01'};
 let saved=null; const requests=[]; const loads={a:0,b:0}; let hold=null;
 const build = payload => {
  const p=payload.p_order, lines=p.new_rolls;
  const purchases=lines.map(l=>({id:`purchase-${l.line_id}`,roll_id:`roll-${l.line_id}`,supplier_id:'supplier-safe',supplier_name:p.supplier_name,brand:l.brand,material:l.material,product_line:l.product_line,color_name:l.color_name,color_hex:l.color_hex,quantity_g:l.quantity_g,package_type:l.package_type,total_price:l.total_price,spool_cost:l.spool_cost,filament_cost:l.total_price-l.spool_cost,currency:p.currency,purchased_at:p.purchased_at}));
  const rolls=purchases.map(v=>({id:v.roll_id,brand:v.brand,material:v.material,product_line:v.product_line,color_name:v.color_name,color_hex:v.color_hex,initial_weight_g:v.quantity_g,available_weight_g:v.quantity_g,low_threshold_g:200,status:'new',currency:v.currency,price_amount:v.total_price,supplier_id:v.supplier_id,package_type:v.package_type,spool_id:null,spool_cost_amount:v.spool_cost,filament_cost_amount:v.filament_cost,purchase_date:p.purchased_at,location:null,qr_payload:null,nfc_tag_id:null}));
  const subtotal=purchases.reduce((sum,v)=>sum+v.total_price,0);
  const order={id:'order-safe',request_id:payload.p_request_id,supplier_id:'supplier-safe',supplier_name:p.supplier_name,purchased_at:p.purchased_at,currency:p.currency,subtotal_amount:subtotal,shipping_amount:0,other_charges_amount:0,total_amount:subtotal,allocation_method:p.allocation_method,cost_confidence:p.cost_confidence};
  const items=purchases.map((v,i)=>({...v,id:`item-safe-${i}`,purchase_history_id:v.id,order_id:order.id,base_amount:v.total_price,filament_base_cost:v.filament_cost,allocated_shipping:0,allocated_other_charges:0,landed_total:v.total_price,filament_landed_cost:v.filament_cost,cost_confidence:'actual'}));
  return {order,items,rolls,purchases,suppliers:[{id:'supplier-safe',name:p.supplier_name,website_url:null,notes:null}],payment:null,replayed:false};
 };
 await context.route('**/*', async route=>{
  const request=route.request(), url=new URL(request.url()), name=url.pathname.split('/').pop();
  if(url.origin===new URL(base).origin) {
   if(url.pathname==='/api/supabase-config') return route.fulfill({json:{url:'https://spool-test.supabase.co',publishableKey:'sb_publishable_test'}});
   return route.continue();
  }
  if(url.origin!=='https://spool-test.supabase.co') return route.abort();
  const bearer=(request.headers().authorization||'').split(' ')[1]||'';
  let sub=''; try { sub=JSON.parse(Buffer.from(bearer.split('.')[1]||'','base64url').toString()).sub; } catch {}
  const own=sub!==users.b.id, user=own?users.a:users.b;
  let result=[];
  if(url.pathname==='/auth/v1/user') result=user;
  else if(name==='user_profiles') result={user_id:user.id,base_currency:'CRC',display_name:own?'Cuenta A':'Cuenta B'};
  else if(name==='get_tester_first_visit') result={status:'active'};
  else if(name==='filament_rolls') { loads[own?'a':'b']++; result=own?[oldRoll,...(saved?.rolls||[])]:[]; }
  else if(name==='purchase_history') result=own?[oldPurchase,...(saved?.purchases||[])]:[];
  else if(name==='purchase_orders') result=own&&saved?[saved.order]:[];
  else if(name==='purchase_order_items') result=own?saved?.items||[]:[];
  else if(name==='suppliers') result=own?saved?.suppliers||[]:[];
  else if(name==='create_purchase_order_v3') {
   assert.equal(own,true,'account B must never send account A\'s order');
   const payload=request.postDataJSON(); requests.push(payload); const call=requests.length;
   if(call===1) return route.fulfill({status:400,json:{code:'P0001',message:'Revisa peso, precio y costo de spool',details:null,hint:null}});
   if(call===2) {
    assert.notEqual(payload.p_request_id,requests[0].p_request_id,'a corrected order after a definite rejection is a new operation');
    assert.ok(payload.p_order.new_rolls.every(l=>l.total_price===9500));
    saved=build(payload);
    return route.fulfill({status:503,json:{message:'Simulated lost response after commit'}});
   }
   assert.equal(payload.p_request_id,requests[1].p_request_id,'retries reuse the uncertain operation');
   assert.deepEqual(payload.p_order,requests[1].p_order,'retries send the immutable original payload');
   if(hold) await hold.promise;
   result={...saved,replayed:true};
  }
  return route.fulfill({json:result});
 });
 const pendingKey = user => `proper-purchase-order-pending:${user.id}`;
 const readPending = user => page.evaluate(key=>sessionStorage.getItem(key),pendingKey(user));
 const switchLive = async user => {
  const before=loads[user===users.a?'a':'b'];
  await page.evaluate(value=>{ localStorage.setItem('sb-spool-test-auth-token',JSON.stringify(value)); const channel=new BroadcastChannel('sb-spool-test-auth-token'); channel.postMessage({event:'SIGNED_IN',session:value}); channel.close(); }, session(user));
  const key=user===users.a?'a':'b';
  for(let i=0;i<100&&loads[key]===before;i++) await page.waitForTimeout(50);
  assert.ok(loads[key]>before,`data reloaded for ${user.email} without reloading the page`);
  await page.waitForTimeout(400);
 };
 const purchasesDialog = () => page.getByRole('dialog',{name:'Mis compras',exact:true});
 const openPurchases = async () => { if(!(await purchasesDialog().isVisible())) await page.getByRole('button',{name:'Compras',exact:true}).click(); await purchasesDialog().waitFor(); return purchasesDialog(); };

 await page.goto(base);
 await page.getByRole('button',{name:new RegExp(`Perfil.*${users.a.email}`)}).waitFor();
 let modal=await openPurchases();
 await modal.getByRole('button',{name:'Nueva orden'}).click();
 await modal.getByLabel('Proveedor de la orden').fill('Safe Shop');
 await modal.getByRole('button',{name:'Agregar filamento',exact:true}).click();
 let editor=page.getByRole('dialog',{name:'Agregar filamento a la compra',exact:true});
 await editor.getByLabel('Nombre del color').fill('Teal');
 await editor.getByLabel('Cantidad de rollos').fill('2');
 await editor.getByLabel('Precio por rollo (CRC)').fill('9000');
 await editor.getByRole('button',{name:'Incluir en la compra'}).click();

 // 1 · Definite rejection: nothing was saved, nothing is kept, the draft can be corrected.
 await modal.getByRole('button',{name:'Guardar orden',exact:true}).click();
 await modal.getByRole('alert').filter({hasText:'rechazó la orden y no guardó nada'}).waitFor();
 assert.match(await modal.getByRole('alert').filter({hasText:'rechazó'}).innerText(),/Revisa peso, precio y costo de spool/);
 assert.equal(await readPending(users.a),null,'a definite rejection leaves no pending attempt');
 assert.equal(await modal.locator('.purchase-pending').count(),0);
 await modal.getByRole('button',{name:'Editar línea 1: Teal',exact:true}).click();
 editor=page.getByRole('dialog',{name:'Editar filamento de la compra',exact:true});
 await editor.getByLabel('Precio por rollo (CRC)').fill('9500');
 await editor.getByRole('button',{name:'Actualizar línea',exact:true}).click();

 // 2 · Committed but the response is lost: the attempt is frozen and stored once.
 await modal.getByRole('button',{name:'Guardar orden',exact:true}).click();
 await modal.getByRole('alert').filter({hasText:'No pudimos confirmar'}).waitFor();
 const original=await readPending(users.a);
 assert.equal(JSON.parse(original).id,requests[1].p_request_id);
 assert.equal(await modal.getByRole('button',{name:'Editar línea 1: Teal',exact:true}).isDisabled(),true);
 assert.equal(await modal.getByRole('button',{name:'Quitar línea 1: Teal',exact:true}).isDisabled(),true);
 assert.equal(await modal.getByRole('button',{name:'Agregar filamento',exact:true}).isDisabled(),true);
 assert.equal(await modal.getByRole('button',{name:'Guardar orden',exact:true}).isDisabled(),true);
 await modal.locator('.purchase-pending-note').filter({hasText:'quedó fijado'}).waitFor();
 await modal.locator('.purchase-pending').scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(evidence,`pending-locked-${width}.png`)});

 // 3 · Closing, "Comprar de nuevo", another draft and cancelling never touch the stored attempt.
 await modal.getByRole('button',{name:'Cerrar ventana'}).click();
 await page.getByRole('button',{name:'Inventario',exact:true}).click();
 await page.getByRole('button',{name:/Charcoal/}).first().click();
 await page.getByRole('button',{name:'Comprar de nuevo',exact:true}).click();
 editor=page.getByRole('dialog',{name:'Agregar filamento a la compra',exact:true});
 await editor.getByRole('region',{name:'Charcoal',exact:true}).waitFor();
 await editor.getByLabel('Precio por rollo (CRC)').fill('11200');
 await editor.getByRole('button',{name:'Incluir en la compra'}).click();
 modal=purchasesDialog();
 await modal.locator('.purchase-pending').waitFor();
 await modal.locator('.purchase-pending-note').filter({hasText:'después de resolver'}).waitFor();
 assert.equal(await modal.getByRole('button',{name:'Guardar orden',exact:true}).isDisabled(),true,'another order cannot overwrite the pending attempt');
 assert.equal(await modal.getByRole('button',{name:'Editar línea 1: Charcoal',exact:true}).isDisabled(),false,'the new draft stays editable');
 await page.screenshot({path:path.join(evidence,`pending-other-draft-${width}.png`)});
 await modal.getByRole('button',{name:'Editar línea 1: Charcoal',exact:true}).click();
 await page.getByRole('dialog',{name:'Editar filamento de la compra',exact:true}).getByRole('button',{name:'Cancelar',exact:true}).click();
 // "Dejar de seguir" asks first and explains it does not cancel the server operation; keep it.
 await modal.locator('.purchase-pending').getByRole('button',{name:'Dejar de seguir en este dispositivo'}).click();
 assert.match(await modal.locator('.purchase-pending').innerText(),/no cancela la orden en el servidor/);
 await modal.locator('.purchase-pending').getByRole('button',{name:'Conservar'}).click();
 await modal.getByRole('button',{name:'Cerrar ventana'}).click();
 assert.equal(await readPending(users.a),original,'the stored attempt is byte-identical after all of this');
 assert.equal(requests.length,2,'no request was sent by closing, re-purchasing or drafting');

 // 4 · Account switch while A's retry is in flight.
 let release; hold={promise:new Promise(resolve=>{release=resolve;})};
 modal=await openPurchases();
 await modal.locator('.purchase-pending').getByRole('button',{name:'Reintentar guardado'}).click();
 for(let i=0;i<100&&requests.length<3;i++) await page.waitForTimeout(50);
 assert.equal(requests.length,3,'A retry reached the server');
 await switchLive(users.b);
 modal=await openPurchases();
 assert.equal(await modal.locator('.purchase-pending').count(),0,'B does not see A\'s pending order');
 assert.equal(await modal.getByRole('button',{name:/Guardando|Reintentando/}).count(),0,'B does not inherit A\'s saving state');
 assert.equal(await modal.getByRole('button',{name:'Nueva orden'}).isEnabled(),true);
 release(); hold=null;
 await page.waitForTimeout(1200);
 assert.equal(await modal.locator('.purchase-invoice-card').count(),0,'A\'s order never reaches B');
 assert.equal(await modal.getByRole('status').count()+await modal.getByRole('alert').count(),0,'no message about A\'s order is shown to B');
 assert.doesNotMatch(await page.locator('body').innerText(),/Orden y prorrateo guardados|ya estaba guardada|Safe Shop|Teal/);
 await page.screenshot({path:path.join(evidence,`pending-account-b-${width}.png`)});
 assert.equal(await readPending(users.b),null);
 assert.equal(await readPending(users.a),original,'A keeps its original attempt while B is active');

 // A comes back: its order is loaded by request_id and the attempt resolves without a new request.
 await switchLive(users.a);
 modal=await openPurchases();
 await modal.locator('.purchase-invoice-card').first().waitFor();
 for(let i=0;i<60&&await readPending(users.a)!==null;i++) await page.waitForTimeout(50);
 assert.equal(await readPending(users.a),null,'A recovered its original operation');
 assert.equal(await modal.locator('.purchase-pending').count(),0);
 assert.equal(requests.length,3,'no duplicate request');
 await page.getByRole('button',{name:'Cerrar ventana'}).click();
 await page.getByRole('button',{name:'Inventario',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:/Teal.*1.?000 g/}).count(),2,'exactly two Teal rolls');
 assert.deepEqual(errors,[]);
 console.log(`PASS ${width}px pending safety: definite rejection → corrected new operation; uncertain → frozen original; close / Comprar de nuevo / other draft keep it; account switch in flight isolates B and A recovers without duplicates`);
 await context.close();
}
(async()=>{await fs.mkdir(evidence,{recursive:true}); const browser=await chromium.launch({headless:true});try{for(const width of [320,390,1280]) { await run(browser,width); await runMultiUnit(browser,width); if(width!==320) await runPendingSafety(browser,width); }}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
