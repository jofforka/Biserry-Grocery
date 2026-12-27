"""Regenerate the consistent public customer navigation; no app or admin data touched."""
from pathlib import Path
import re,html
root=Path(__file__).resolve().parents[1]
PAGES={
 'index.html':('Home','home','index.html','Home'),
 'shop.html':('Shop','shop','index.html','Home'),
 'shopping-planner.html':('My shopping list','list','shop.html','Shop'),
 'farmers-market.html':('Ask for prices','list','shopping-planner.html#requests','My list'),
 'cart.html':('Your cart','cart','shop.html','Shop'),
 'checkout.html':('Send your order','cart','cart.html','Cart'),
 'track-order.html':('Your orders','orders','index.html','Home'),
 'order-success.html':('Order received','orders','track-order.html','Track order'),
 'payment.html':('Pay your order','orders','track-order.html','Track order'),
 'account.html':('My account','orders','index.html','Home'),
 'partners.html':('Partner shops','shop','shop.html','Shop'),
 'shopping-help.html':('Shopping help','home','index.html','Home'),
 'dispatch.html':('Delivery service','home','index.html','Home'),
 'dispatch-track.html':('Track delivery','orders','dispatch.html','Delivery service'),
 'offline.html':('Offline','home','index.html','Home'),
 'food-savings.html':('Save for food','home','index.html','Home')
}
icons={
 'home':'<path d="m3 10 9-7 9 7v10H15v-6H9v6H3z"/>',
 'shop':'<path d="M4 8h16l-1 13H5zM8 8V6a4 4 0 0 1 8 0v2"/>',
 'list':'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h4"/>',
 'cart':'<path d="M2.5 4h2.5l2 11h12l2-8H6"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="18" cy="19.5" r="1.5"/>',
 'orders':'<path d="M4 4h16v16H4zM7 8h10M7 12h10M7 16h5"/><path d="m18 4 2 2"/>',
 'menu':'<path d="M4 6h16M4 12h16M4 18h16"/>',
 'back':'<path d="m14 5-7 7 7 7M7 12h13"/>'
}
def icon(k):
 return '<svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[k]+'</svg>'
tabs=[('home','Home','index.html'),('shop','Shop','shop.html'),('list','My list','shopping-planner.html#requests'),('cart','Cart','cart.html'),('orders','Orders','track-order.html')]
def navlinks(active,mobile=False,menu=False):
 result=[]
 for key,title,href in tabs:
  attrs=' aria-current="page" class="current"' if key==active else ''
  badge=('<span class="journeyBadge" data-list-count hidden>0</span>' if key=='list' else '<span class="journeyBadge" id="'+('bottomCartCount' if mobile else 'navCartCount')+'">0</span>') if not menu and key in ['list','cart'] else ''
  result.append(f'<a href="{href}"{attrs}>{icon(key) if mobile else ""}<span>{title}</span>{badge}</a>')
 return ''.join(result)
def shell(page,target):
 title,active,fallback,label=PAGES[page]
 nav=navlinks(active)
 more=''.join(f'<a href="{link}">{text}</a>' for link,text in [('food-savings.html','Save for food (Ajo)'),('account.html','My account'),('farmers-market.html#my-quotes','My price requests'),('shopping-planner.html#meals','Shop by meal'),('shopping-planner.html#business','Bulk & business orders'),('partners.html','Partner shops'),('dispatch.html','Delivery service'),('shopping-help.html','Help')])
 head=f'''<!-- CUSTOMER-SHELL:START -->
<a class="journeySkip" href="#{target}">Skip to main content</a>
<header class="topbar customerShell">
  <a class="customerBrand" href="index.html" aria-label="Biserry Groceries home"><img class="logo-img" src="assets/logo.png" alt="" width="42" height="42"><span><strong>Biserry</strong><small>Groceries</small></span></a>
  <nav class="customerDesktopNav" aria-label="Main shopping navigation">{nav}</nav>
  <div class="customerHeaderActions"><a class="customerCartLink" href="cart.html" aria-label="Open cart">{icon('cart')}<span class="journeyBadge" id="headerCartCount">0</span></a><button class="mobileMenuBtn customerMenuBtn" id="mobileMenuBtn" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="mainNav">{icon('menu')}<span>Menu</span></button></div>
  <nav id="mainNav" class="customerMenu" aria-label="Shopping and services"><div class="customerMenuMain">{navlinks(active,menu=True)}</div><p class="journeyMenuCaption">More ways to shop</p>{more}</nav>
</header>'''
 if page!='index.html':
  head+=f'<div class="customerLocation"><a id="customerBack" class="customerBack" href="{fallback}">{icon("back")}<span data-back-label>Back to {label}</span></a><span class="customerPageName">{title}</span></div>'
 if page in ['index.html','shop.html','cart.html']:
  head+='<aside class="customerListStrip" id="customerListStrip" hidden><span><strong data-request-count>0</strong> item(s) waiting for a price</span><a href="shopping-planner.html#requests">Open my list →</a></aside>'
 if page in ['cart.html','checkout.html','order-success.html','payment.html','track-order.html']:
  stage=1 if page=='cart.html' else 2 if page=='checkout.html' else 3
  head+='<div class="customerProgress" aria-label="Shopping steps">'+''.join(f'<span'+(' class="current" aria-current="step"' if n==stage else '')+f'><b>{n}</b> {v}</span>' for n,v in [(1,'Cart'),(2,'Send order'),(3,'Track & pay')])+'</div>'
 head+='\n<!-- CUSTOMER-SHELL:END -->'
 tail=f'''<!-- CUSTOMER-FOOT:START -->
<nav class="customerBottomNav" aria-label="Quick shopping navigation">{navlinks(active,mobile=True)}</nav>
<footer class="customerFooter"><strong>Biserry Groceries</strong><p>Amac Market, Abuja · Delivery &amp; pickup</p><p class="journeyContact">Support: +234 810 058 4211 · Orders: +234 811 810 3510</p><div><a href="shopping-help.html">Shopping help</a><a href="farmers-market.html#my-quotes">My price requests</a><a href="https://wa.me/2348100584211" target="_blank" rel="noopener noreferrer">WhatsApp support</a></div><small>Prices and availability are confirmed before payment. External partner sellers have separate checkout.</small></footer>
<!-- CUSTOMER-FOOT:END -->'''
 return head,tail
for page in PAGES:
 p=root/page;s=p.read_text()
 first=re.search(r'<main\b[^>]*>',s,re.I) or re.search(r'<section\b[^>]*>',s,re.I)
 if not first:raise ValueError(page+" missing main target")
 tag=first.group(0)
 existing=re.search(r'\bid="([^"]+)"',tag)
 target=existing.group(1) if existing else "customerContent"
 if not existing: s=s[:first.start()]+tag[:-1]+' id="customerContent" tabindex="-1">'+s[first.end():]
 head,tail=shell(page,target)
 s=re.sub(r'<!-- CUSTOMER-SHELL:START -->.*?<!-- CUSTOMER-SHELL:END -->','',s,flags=re.S)
 s=re.sub(r'<!-- CUSTOMER-FOOT:START -->.*?<!-- CUSTOMER-FOOT:END -->','',s,flags=re.S)
 s=re.sub(r'<header\b[^>]*>.*?</header>','',s,count=1,flags=re.S|re.I)
 s=re.sub(r'<nav\b[^>]*class="bottomNav"[^>]*>.*?</nav>','',s,flags=re.S|re.I)
 s=re.sub(r'<footer\b[^>]*>.*?</footer>','',s,count=1,flags=re.S|re.I)
 s=re.sub(r'<body\b([^>]*)>',lambda m:'<body'+re.sub(r'\sdata-customer-page="[^"]*"','',m.group(1))+' data-customer-page="'+page+'">'+head,s,count=1,flags=re.I)
 s=re.sub(r'<link[^>]+href="css/customer-journey.css[^"]*"[^>]*>','',s)
 s=s.replace('</head>','<link rel="stylesheet" href="css/customer-journey.css?v=20261227-journey"></head>',1)
 s=re.sub(r'<script[^>]+src="js/customer-shell.js[^"]*"[^>]*></script>','',s)
 # Keep script execution and existing feature IDs intact. Place navigation/footer before scripts.
 pos=s.find('<script',s.find('</main>') if '</main>' in s else s.find('<!-- CUSTOMER-SHELL:END -->'))
 if pos<0:pos=s.find('</body>')
 s=s[:pos]+tail+'\n<script type="module" src="js/customer-shell.js?v=20261227-journey"></script>\n'+s[pos:]
 p.write_text(s)
