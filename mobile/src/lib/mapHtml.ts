/** Mapa Leaflet + OpenStreetMap dentro de un WebView (sin claves de API). Recibe datos con window.setData(json). */
export const MAP_HTML = `<!doctype html>
<html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<style>html,body,#m{height:100%;margin:0;background:#111418}.pin{width:34px;height:34px;border-radius:50%;border:3px solid #e8e5d9;display:flex;align-items:center;justify-content:center;color:#fff;font:700 13px system-ui;box-shadow:0 2px 8px rgba(0,0,0,.5)}.me{width:16px;height:16px;border-radius:50%;background:#4c8dff;border:3px solid #fff;box-shadow:0 0 0 6px rgba(76,141,255,.3)}</style>
</head><body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var map=L.map('m',{zoomControl:true}).setView([-17.3936,-66.1571],15);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap'}).addTo(map);
var layer=L.layerGroup().addTo(map), meMarker=null, fitted=false;
var colors={high:'#2f9e5b',low:'#c98a14',full:'#c0262d',unavailable:'#5e626b'};
window.setData=function(json){
  var d=JSON.parse(json); layer.clearLayers();
  d.lanes.forEach(function(l){
    var icon=L.divIcon({className:'',html:'<div class="pin" style="background:'+colors[l.level]+'">'+l.available+'</div>',iconSize:[34,34],iconAnchor:[17,17]});
    L.marker([l.lat,l.lng],{icon:icon}).addTo(layer).on('click',function(){window.ReactNativeWebView.postMessage(JSON.stringify({type:'select',id:l.id}))});
  });
  if(d.me){ if(meMarker) map.removeLayer(meMarker); meMarker=L.marker([d.me.lat,d.me.lng],{icon:L.divIcon({className:'',html:'<div class="me"></div>',iconSize:[16,16],iconAnchor:[8,8]})}).addTo(map); }
  if(!fitted){ var pts=d.lanes.map(function(l){return [l.lat,l.lng]}); if(d.me) pts.push([d.me.lat,d.me.lng]); if(pts.length){map.fitBounds(pts,{padding:[40,40],maxZoom:17}); fitted=true;} }
  if(d.focus){ map.flyTo([d.focus.lat,d.focus.lng],17,{duration:.6}); }
};
window.ReactNativeWebView.postMessage(JSON.stringify({type:'ready'}));
</script></body></html>`
