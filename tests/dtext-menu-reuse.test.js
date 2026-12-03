import { afterEach, expect, it, vi } from 'vitest';
import { DTextPictureTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/DTextPictureTranslator.js';
import { getAutomaticPluginNamePattern } from '../cheat-engine/www/cheat/js/translation-runtime/QuickTranslationRules.js';
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js',()=>({loadMapDataById:vi.fn()}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
function setup(){
 let serial=0;
 class Screen {
  constructor(){this.pictures=new Map();this.info={value:'Stat: 20',size:24,usingVariables:[2],originalValue:'Stat: \\V[2]'};}
  picture(id){return this.pictures.get(id);}
  showPicture(id,name,x=0){
   // Native MV creates a fresh Game_Picture and new generated name every time.
   this.pictures.set(id,{_name:name||String(++serial),x,dTextInfo:name?null:{...this.info,usingVariables:[...this.info.usingVariables]}});
  }
 }
 vi.stubGlobal('window',{Utils:{RPGMAKER_NAME:'MV'},Game_Screen:Screen});
 return {Screen,screen:new Screen()};
}
it('avoids repeated bitmap invalidations when an MV menu redraws unchanged DText every frame',()=>{
 const {screen}=setup();new DTextPictureTranslator().installMVPictureReuseHook();
 let renderedName=null,loads=0;
 for(let frame=0;frame<120;frame++){
  screen.showPicture(5,'',frame);
  const p=screen.picture(5);if(p._name!==renderedName){renderedName=p._name;loads++;}
  expect(p.x).toBe(frame);
 }
 expect(loads).toBe(1);
 screen.info.value='Stat: 21';screen.showPicture(5,'',121);expect(screen.picture(5)._name).not.toBe(renderedName);
});
it('invalidates reuse for text, style or dependency changes and preserves ordinary images',()=>{
 const {screen}=setup();new DTextPictureTranslator().installMVPictureReuseHook();screen.showPicture(5,'');
 for(const [key,value] of [['size',30],['font','Other Font'],['align',2],['color','red'],['windowFrame',true],['usingVariables',[3]]]){
  const previous=screen.picture(5)._name;screen.info[key]=value;screen.showPicture(5,'');expect(screen.picture(5)._name).not.toBe(previous);
 }
 screen.showPicture(5,'portrait');expect(screen.picture(5)._name).toBe('portrait');expect(screen.picture(5).dTextInfo).toBe(null);
 screen.showPicture(5,'');expect(screen.picture(5)._name).not.toBe('portrait');
});
it('requires the matching enabled parser and at least one match; YEP NW means weapon, not speaker',()=>{
 const names=vi.fn(()=>new Map([['Alice',1]]));
 expect(getAutomaticPluginNamePattern([{name:'MPP_MessageEX',status:false}],names)).toBe(null);expect(names).not.toHaveBeenCalled();
 const onlyN=pattern=>pattern.includes('nw')?new Map():new Map([['Alice',1]]);
 expect(getAutomaticPluginNamePattern([{name:'folder/YEP_MessageCore',status:true}],onlyN).names.size).toBe(1);
 expect(getAutomaticPluginNamePattern([{name:'MPP_MessageEX',status:true}],()=>new Map())).toBe(null);
});
