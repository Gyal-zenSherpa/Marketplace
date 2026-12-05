"""Run with a temporary test-user session from lovable auth-session.
No email is sent; all mail checks use a nonexistent order.
"""
import asyncio, json, os
from pathlib import Path
from playwright.async_api import async_playwright
from lovable_playwright_defaults import signed_in_context

async def main():
 async with async_playwright() as p:
  browser = await p.chromium.launch(headless=True)
  context = await signed_in_context(browser)
  page = await context.new_page()
  requests = []
  page.on('request', lambda r: requests.append(r) if '/rest/v1/products' in r.url else None)
  await page.goto('http://localhost:8080', wait_until='networkidle')
  await page.goto('http://localhost:8080/orders',wait_until='networkidle')
  assert 'Sign In' not in (await page.locator('main').inner_text()), 'Test account must be signed in'
  # Session is read only for authenticated requests to this app's own backend.
  session = await page.evaluate('''() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    return key ? JSON.parse(localStorage.getItem(key)) : null;
  }''')
  assert session and session.get('access_token')
  assert requests, 'Catalog request supplies the app backend origin'
  base = requests[0].url.split('/rest/v1/')[0]
  headers = {'apikey': requests[0].headers['apikey'], 'Authorization': 'Bearer ' + session['access_token'], 'Content-Type': 'application/json', 'Prefer': 'return=representation'}
  uid = session['user']['id']
  async def call(path, method='GET', data=None):
   r = await context.request.fetch(base+path,method=method,headers=headers,data=json.dumps(data) if data is not None else None)
   return r.status, await r.json() if (await r.text()) else None
  if not os.environ.get('TEST_PROCESSED_ORDER'):
   status,_ = await call('/rest/v1/orders','POST',{'user_id':uid,'total':10,'status':'delivered'})
   assert status >= 400, 'Shopper cannot create a delivered order'
   status,created = await call('/rest/v1/orders','POST',{'user_id':uid,'total':10,'status':'pending'})
   assert status == 201, 'Normal pending order must remain possible'
   order = created[0]['id']
   Path('/tmp/browser/security-order.json').write_text(json.dumps({'order_id':order,'user_id':uid}))
   status,_ = await call('/rest/v1/orders?id=eq.'+order,'PATCH',{'status':'delivered'})
   assert status >= 400, 'Shopper cannot mark an order delivered'
   status,_ = await call('/rest/v1/orders?id=eq.'+order,'PATCH',{'payment_proof_url':'test-payment-proof'})
   assert status == 200, 'Pending payment proof updates must work'
   status,_ = await call('/rest/v1/user_loyalty','POST',{'user_id':uid,'available_points':100})
   assert status >= 400, 'Direct starting balance inserts must be blocked'
   status,a = await call('/rest/v1/rpc/ensure_my_starting_loyalty','POST',{})
   status2,b = await call('/rest/v1/rpc/ensure_my_starting_loyalty','POST',{})
   assert status == 200 and status2 == 200 and a['id']==b['id'] and a['available_points']==100 and b['available_points']==100, 'Welcome points are initialized exactly once'
   for name in ['send-order-confirmation','send-shipping-update','send-application-email']:
    status,_ = await call('/functions/v1/'+name,'POST',{'orderId':'00000000-0000-4000-8000-000000000000','userId':uid,'userEmail':'nobody@example.com'})
    assert status in [403,404], 'Cannot send fake or unauthorized notices: '+name
   print('PASS: pending order, locked progress, payment proof, no self-inserted points, idempotent 100-point welcome bonus, fake/unauthorized email denials')
  else:
   order=os.environ['TEST_PROCESSED_ORDER']
   status,products=await call('/rest/v1/products?select=id&limit=1')
   assert status==200 and products
   status,_=await call('/rest/v1/order_items','POST',{'order_id':order,'product_id':products[0]['id'],'product_name':'Fake','product_price':1,'quantity':1})
   assert status>=400, 'Cannot append a new product to a processed order'
   status,review=await call('/rest/v1/product_reviews','POST',{'user_id':uid,'product_id':products[0]['id'],'rating':5,'content':'Temporary security check','is_verified_purchase':True})
   assert status==201 and review[0]['is_verified_purchase'] is False, 'Cannot invent a verified purchase badge'
   status,_=await call('/rest/v1/product_reviews?id=eq.'+review[0]['id'],'DELETE')
   assert status==200, 'Remove temporary review'
   print('PASS: cannot add fake purchase evidence or invent a verified badge')
  await page.screenshot(path='/tmp/browser/security-orders.png')
  await browser.close()
asyncio.run(main())
