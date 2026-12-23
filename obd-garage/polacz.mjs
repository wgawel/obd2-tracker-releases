// The code sits after # in the address, so it never reaches the server or the tunnel in a page request.
const code=decodeURIComponent(location.hash.slice(1)).toUpperCase().replace(/[^0-9A-Z]/g,'')
const ok=/^[0-9A-Z]{8}$/.test(code),$=id=>document.getElementById(id)
$(ok?'ready':'empty').hidden=false
if(ok){
  $('code').textContent=code.slice(0,4)+'-'+code.slice(4)
  $('open').href='intent://polacz?u='+encodeURIComponent(location.origin)+'&c='+code+'#Intent;scheme=obdtracker;package=pl.wgawel.obd;S.browser_fallback_url='+
    encodeURIComponent(location.origin+'/apk')+';end'
}
