/* Installing is optional. Do not interrupt shopping with an unsolicited pop-up. */
let deferredInstallPrompt=null;
const installAction=document.getElementById("biserryInstallHelpBtn");
const help=document.getElementById("biserryInstallStatus");
const installed=()=>window.matchMedia("(display-mode: standalone)").matches||window.navigator.standalone===true;
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();deferredInstallPrompt=event;});
window.addEventListener("appinstalled",()=>{if(help)help.textContent="Biserry has been added to your phone.";if(installAction)installAction.disabled=true;});
if(installAction)installAction.addEventListener("click",async()=>{
 if(installed()){help.textContent="Biserry is already installed.";return;}
 if(!deferredInstallPrompt){help.textContent="On iPhone: open Biserry in Safari, tap Share, then Add to Home Screen. On Android: open the browser menu and choose Install app or Add to Home screen.";return;}
 const prompt=deferredInstallPrompt;deferredInstallPrompt=null;try{await prompt.prompt();const result=await prompt.userChoice;help.textContent=result.outcome==="accepted"?"Installation requested.":"You can keep shopping without installing.";}catch{help.textContent="Use your browser menu to add Biserry to your home screen.";}
});
