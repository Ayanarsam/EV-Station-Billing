/* runs first, in the page head: no framing by other sites, and the saved light or dark choice before anything is drawn */
if(top!==self){document.documentElement.style.display='none';try{top.location=self.location}catch(e){}}
try{var _t=JSON.parse(localStorage.getItem('ev_theme'));if(_t==='light'||_t==='dark')document.documentElement.dataset.theme=_t}catch(e){}
