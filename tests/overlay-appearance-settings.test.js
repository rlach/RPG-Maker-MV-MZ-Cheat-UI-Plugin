import {afterEach,expect,it,vi} from 'vitest';
const settings=vi.hoisted(()=>new Map());
vi.mock('../cheat-engine/www/cheat/js/UnifiedSettings.js',()=>({getUnifiedSetting:(key,fallback)=>settings.has(key)?settings.get(key):fallback,setUnifiedSetting:(key,value)=>settings.set(key,value)}));
import {getOverlayDimWhenNotHovered,setOverlayDimWhenNotHovered,OVERLAY_APPEARANCE_EVENT} from '../cheat-engine/www/cheat/js/OverlayAppearanceSettings.js';
import {subscribeRootWindowEvent} from '../cheat-engine/www/cheat/js/RootWindowState.js';
afterEach(()=>{vi.unstubAllGlobals();settings.clear();});
it('keeps the overlay opaque by default and restores an explicitly saved fading preference',()=>{
 vi.stubGlobal('window',{});expect(getOverlayDimWhenNotHovered()).toBe(false);settings.set('overlayDimWhenNotHovered',true);vi.stubGlobal('window',{});expect(getOverlayDimWhenNotHovered()).toBe(true);
 settings.set('overlayDimWhenNotHovered','false');vi.stubGlobal('window',{});expect(getOverlayDimWhenNotHovered()).toBe(false);
});
it('persists and broadcasts appearance changes from a separate settings window to the main overlay',()=>{
 const root={};vi.stubGlobal('window',root);settings.set('ui',{openInSeparateWindow:true});const mainChanged=vi.fn(()=>getOverlayDimWhenNotHovered());const stopMain=subscribeRootWindowEvent(OVERLAY_APPEARANCE_EVENT,mainChanged);
 vi.stubGlobal('window',{__CHEAT_EXTERNAL_WINDOW__:true,opener:root});const settingsChanged=vi.fn(()=>getOverlayDimWhenNotHovered());const stopSettings=subscribeRootWindowEvent(OVERLAY_APPEARANCE_EVENT,settingsChanged);
 setOverlayDimWhenNotHovered(true);expect(settings.get('overlayDimWhenNotHovered')).toBe(true);expect(mainChanged).toHaveReturnedWith(true);expect(settingsChanged).toHaveReturnedWith(true);
 setOverlayDimWhenNotHovered(false);expect(mainChanged).toHaveLastReturnedWith(false);expect(settingsChanged).toHaveLastReturnedWith(false);expect(settings.get('ui')).toEqual({openInSeparateWindow:true});
 vi.stubGlobal('window',{});expect(getOverlayDimWhenNotHovered()).toBe(false);stopMain();stopSettings();
});
