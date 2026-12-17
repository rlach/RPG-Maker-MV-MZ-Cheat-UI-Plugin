declare const $gamePlayer: any;
declare const $gameMap: any;
declare const $gameParty: any;
declare const $gameActors: any;
declare const $gameTroop: any;
declare const $gameSystem: any;
declare const $gameSwitches: any;
declare const $gameVariables: any;
declare const $gameTemp: any;
declare const $gameMessage: any;
declare const $dataActors: any;
declare const $dataClasses: any;
declare const $dataSkills: any;
declare const $dataItems: any;
declare const $dataWeapons: any;
declare const $dataArmors: any;
declare const $dataEnemies: any;
declare const $dataTroops: any;
declare const $dataStates: any;
declare const $dataMap: any;
declare const $dataMapInfos: any;
declare const $dataCommonEvents: any;
declare const $dataSystem: any;

declare const SceneManager: any;
declare const Scene_Shop: any;
declare const Scene_EroStatus: any;
declare const Window_DefeatText: any;
declare const Sprite_Text: any;
declare const Sprite_TextEx: any;
declare const Window_MessageEx: any;
declare const Window_ChoiceListEx: any;
declare const DataManager: any;
declare const BattleManager: any;
declare const Torigoya: any;
declare const Game_Battler: any;
declare const ImageManager: any;
declare const AudioManager: any;
declare const SoundManager: any;
declare const StorageManager: any;
declare const Input: any;
declare const TouchInput: any;

declare const Game_Actor: any;
declare const Game_CharacterBase: any;
declare const Game_Chronus: any;
declare const Game_Event: any;
declare const Game_Party: any;
declare const Game_Interpreter: any;
declare const Game_Message: any;
declare const Game_System: any;
declare const Game_Variables: any;
declare const Game_Player: any;
declare const Game_Map: any;
declare const Window_MapName: any;
declare const Window_NameInput: any;
declare const Game_Screen: any;

declare const Scene_Base: any;
declare const Scene_Map: any;
declare const Window_MenuEx: any;
declare const Scene_Message: any;
declare const Scene_Battle: any;
declare const Scene_HelpWindow: any;
declare const Scene_Title: any;
declare const Scene_Save: any;
declare const Scene_Load: any;
declare const Scene_Menu: any;

declare const Spriteset_Base: any;
declare const Sprite: any;
declare const Window_Base: any;
declare const Window_Selectable: any;
declare const Window_SavefileList: any;
declare const Window_Message: any;
declare const Window_NameBox: any;
declare const Sprite_Character: any;
declare const Window_Command: any;
declare const Window_EroStatus: any;
declare const Scene_InnDiary: any;
declare const Game_Party: any;

declare const Alert: any;

/** Saba_Tachie plugin namespace (立ち絵プラグイン by Sabakan). */
declare const Saba:
    | {
          Tachie?: {
              Window_TachieMessage?: any;
              [key: string]: any;
          };
          BackLog?: {
              $gameBackLog?: any;
              [key: string]: any;
          };
          [key: string]: any;
      }
    | undefined;
declare const Window_MenuCommand: any;
declare const Window_ScrollText: any;
declare const Window_BattleLog: any;
declare const Window_TitleCommand: any;
declare const Window_Options: any;
declare const Window_Help: any;
declare const Window_ActorCommand: any;
declare const Window_ItemCategory: any;
declare const Window_ItemListM: any;
declare const Window_ChoiceList: any;
declare const Window_GalgeChoiceList: any;
declare const Window_EquipStatus: any;
declare const Window_EquipCommand: any;
declare const Window_EquipSlot: any;
declare const Window_EquipItem: any;
declare const Window_ShopCommand: any;
declare const Window_ShopBuy: any;
declare const Window_ShopSell: any;
declare const Window_ShopNumber: any;
declare const Window_ShopStatus: any;
declare const Window_InfoMenu: any;
declare const Window_StatusBase: any;
declare const Window_Gab: any;
declare const Window_Prompt: any;
declare const JavaHut: any;

declare const Game_Picture: any;
declare const Spriteset_Map: any;
declare const PluginManager: any;
declare const ConfigManager: any;
declare const TouchInput: any;
declare const Graphics: any;
declare const Utils: any;
declare const Imported: any;
declare function require(name: string): any;

declare const Bitmap: any;

declare interface Window {
    MM_AnimatedText?: any;
    MMChoiceButtonEx?: any;
    gl_translate?: (text: string) => string;
    $textSplitter?: any;
    Nore?: any;
    Window_Fukidashi?: any;
    Window_Message2?: any;
    ClickerDialogue?: any;
    DKTools?: any;
    _?: any;
    EventIndicators?: any;
    nw?: any;
    Vue?: any;
    __CHEAT_EXTERNAL_WINDOW__?: boolean;
    GLOBAL_SHORTCUT?: typeof import('../cheat-engine/www/cheat/js/GlobalShortcut.js').GLOBAL_SHORTCUT;
    $externMessage?: any;
    $externMessageCSV?: string;
    $gameMessage?: any;
    $gameTemp?: any;
    $gameParty?: any;
    $gameSystem?: any;
    Saba?: {
        Tachie?: { Window_TachieMessage?: any; [key: string]: any };
        BackLog?: { $gameBackLog?: any; [key: string]: any };
        [key: string]: any;
    };
    $gameActors?: any;
    $dataMap?: any;
    $dataActors?: any;
    $dataMapInfos?: any;
    $dataCommonEvents?: any;
    $dataTroops?: any;
    $dataSystem?: any;
    $plugins?: any[];
    $gameVariables?: any;
    $dataItems: any;
    $dataWeapons: any;
    $dataArmors: any;
    $dataSkills: any;
    Bitmap?: any;
    __ensureTranslationRuntime?: () => any;
    __TranslationRuntime?: any;
    __ensureTranslateOnTheFlyRuntime?: () => any;
    __TranslateRuntime?: any;
    __CHEAT_MAIN_WINDOW__?: Window | null;
    __CHEAT_EVENT_LABEL_TRANSLATOR_HOOKED__?: boolean;
    GeneralCheat?: any;
    GameSpeedCheat?: any;
    SpeedCheat?: any;
    SceneCheat?: any;
    Scene_Base?: any;
    Scene_Options?: any;
    Scene_FastTravel?: any;
    Scene_Menu?: any;
    NovelEngine?: any;
    ScenarioPack?: any;
    Opening?: any;
    Scene_Shop?: any;
    Scene_Battle?: any;
    Scene_Equip?: any;
    Scene_Item?: any;
    Scene_Skill?: any;
    Rectangle?: new (x: number, y: number, width: number, height: number) => any;
    Utils?: typeof Utils;
    Scene_EroStatus?: any;
    Window_DefeatText?: any;
    Window_MessageEx?: any;
    Window_ChoiceListEx?: any;
    Window_QuestData?: any;
    Iz?: any;
    Spriteset_Base?: any;
    CageOfOrder_EroticAttackSystem?: any;
    Scene_Message?: any;
    SceneManager?: any;
    Scene_Name?: any;
    MessageCheat?: any;
    Game_Message?: any;
    Game_Screen?: any;
    Game_System?: any;
    Game_Party?: any;
    Game_Picture?: any;
    Game_Event?: any;
    Game_CharacterBase?: any;
    ImageManager?: any;
    Game_Interpreter?: any;
    Spriteset_Map?: any;
    DataManager?: any;
    Scene_Map?: any;
    PluginManagerEx?: { convertEscapeCharactersEx(text: string, ...args: unknown[]): string };
    Scene_Config?: { prototype: { create(): void; update(): void } };
    InfoPopup?: { _renderPage(...args: unknown[]): void };
    ConfirmDialog?: { show(...args: unknown[]): void };
    TimeMachinePicker?: { show(...args: unknown[]): void };
    ClosedRoomNotice?: { show(...args: unknown[]): void };
    Window_MenuEx?: any;
    Window_Base?: any;
    Window_Selectable?: any;
    Window_Command?: any;
    TextManager?: any;
    Window_EroStatus?: any;
    Scene_InnDiary?: any;
    Window_Message?: any;
    Window_NameBox?: any;
    OtakuUI?: any;
    Sprite_Character?: any;
    MUUI_Localization?: any;
    Window_SavefileList?: any;
    Window_History?: any;
    Window_EroStaNPC?: any;
    Window_Options?: any;
    Window_MenuCommand?: any;
    Window_ActorCommand?: any;
    Window_ItemCategory?: any;
    Window_ItemListM?: any;
    Window_TitleCommand?: any;
    Window_StatusBase?: any;
    Window_StatusData?: any;
    Window_StatusCategory?: any;
    Window_Gab?: any;
    Window_Prompt?: any;
    JavaHut?: any;
    Window_InfoMenu?: any;
    Scene_MapTravel?: any;
    Scene_CompositeMenu?: any;
    Window_CompositeIndex?: any;
    Window_CompositeStatus?: any;
    Window_RTK_SingleCommand?: any;
    Window_ATSelAct?: any;
    Window_ViewAct?: any;
    Window_Wake?: any;
    Window_SoloInfo?: any;
    Window_SoloStatus?: any;
    Window_SoloEquip?: any;
    Window_Help?: any;
    Window_PictureGalleryList?: any;
    Window_CustomMenuCommand?: any;
    Window_CustomMenu?: any;
    Window_CustomMenuDataList?: any;
    Window_ChoiceList?: any;
    Window_GalgeChoiceList?: any;
    PluginManager?: any;
    ConfigManager?: any;
    Alert?: any;
}

declare const CBR: any;

declare const Window_SceneExtra: any;

declare const TextResource: any;

declare const Window_MenuStatus: any;

declare const Window_Confirm: any;
declare const Window_keikenReki: any;
declare const CBR_evRecos: any;
declare const CBR_hSceneList: any;

declare const Window_Info: any;
declare const Window_evList: any;
declare const Window_EvText: any;
declare const Window_evCategory: any;

declare const Window_CommonEventMenu: any;

declare const RadarChart: any;
declare const getActorDescription: any;
declare const Window_EnemyBookStatus: any;

declare const Map_Name_Hud: any;

declare const _PD_EventInfomation: any;

declare const RTK: any;

declare function getTaneoyaName(id: number): string;
declare function getBabyName(id: number): string;

declare const CsvImportor: { parseFromCSV(text: string): string[][] };

declare const ADV_System: any;

/** Project3 author suite presentation API (MZ). */
interface Window {
    Project3DialogueWindow?: Readonly<{
        draw(bitmap: unknown, options?: Record<string, unknown>): unknown;
        [key: string]: unknown;
    }>;
    PIXI?: { Text?: { prototype: object } };
}

declare const $dataContainerProperties: any;

declare function RYBA_CreateSkillDescriptionForCommand(skill: any): string;

declare function RYBA_GetItemDescription(item: any): string;

// FTKR CustomSimpleActorStatus presentation entry points (MV).
interface Window_Base {
    drawCssActorEquip(actor: any, x: number, y: number, width: number, equipId: number): number;
    drawGreedNeedText?(y: number, rate: number): number;
    drawCssProfile(actor: any, x: number, y: number, width: number): number;
}

// Native battle input lifecycle used before forced victory (MV/MZ).
interface Scene_Battle {
    _partyCommandWindow: any;
    _actorCommandWindow: any;
    _skillWindow: any;
    _itemWindow: any;
    _actorWindow: any;
    _enemyWindow: any;
}
