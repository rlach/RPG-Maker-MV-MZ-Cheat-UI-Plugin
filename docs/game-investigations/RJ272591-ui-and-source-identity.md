# RJ272591: source identity, save values, synthesis and ability allocation

Inspected the VREA 1.5 game files read-only. All reported UI text is dynamic;
the screenshots do not require replacement graphics.

## Skill/item cache pollution

FTKR_SkillExpansion's translator hydrated skill fields in `makeSepData`,
`getSkill`, `sepSkill`, and `skills` through a resolver that tracked cache use.
Those hooks run for ordinary actor/game updates, outside battle. They must not
mark their fields seen or harvest missing entries. The resolver now supports
an explicit `trackUsage: false` option for that background work; ordinary
presentation lookup keeps tracking enabled.

The generic Window_Help hook also passed items into the skill translator.
Looking up an item ID in `$dataSkills` could give it an unrelated skill name
or description and create skill-namespace entries for item text. For example,
`水上歩行の証` is item 777, with item description
`水上歩行Aを覚えるにはこれが必要`; it is not an unscanned skill. Item, weapon,
and armor payloads are now excluded from skill hydration. Item help resolves
`item_description`, alongside the existing weapon/armor handling.

Hydrated fields now retain their source identity, including authoritative empty
source strings. The first generated description slot inherits the original
base description rather than a previously translated display string. Disabling
translation restores translator-owned fields and description slots when those
objects are accessed. Existing polluted cache entries were not deleted or
migrated.

## Save-screen progress and objective

TMSaveDataLabel reads progress from variable 143 and the next objective from
variable 141, stores their raw values in save metadata, then draws `label.value`.
The translator previously handled only name/footer, so main-menu translations
did not apply here. String values now resolve through `variable_value`,
`plugin_tm_solo_menu`, and the label cache at presentation only. Numbers and
the original label/save metadata remain unchanged. No variable settings or
save files were modified.

## Synthesis

RTK1_Composite v1.17 registers bilingual captions via `RTK.text(English,
Japanese)`. Its previous translator covered custom command titles only.
Scanning now also extracts the Japanese UI registrations, while preserving
command-title extraction and the registered command callback hook. Drawing
hooks are scoped to the synthesis index, status, single-command, and private
help windows. This covers titles, materials, cost, success rate, owned quantity,
execute, shop/workroom variants and result captions. Recipe IDs, resource names,
and RTK text-table identifiers are unchanged.

## Ability allocation

AnTares reads the bottom reset caption directly from its `resettext` parameter:
`ポイントリセット（物語の進行でPの上限が変動します）`.
The dedicated translator collects that whole string, point/limit labels, and
the configurable command caption from the original manifest. It translates
only the three AnTares drawing windows. Point variables, costs, caps and reset
behavior are unchanged.

Initialization correction (2.2.60): AnTares declares all three window classes
inside its IIFE; they are not exported on `window`. The original translator
incorrectly waited for global constructors and therefore exhausted startup
retries. It now uses the shared scoped catalog drawing hook on `Window_Base`,
restricted to the private AnTares constructor names. A regression models private
classes without global exports and verifies all three windows, unrelated
windows, repeated drawing, original source tracking, and disabled translation.

Tests cover background tracking suppression, item/skill identity, repeated
hydration and redraws, installed FTKR help hooks, save metadata preservation,
RTK captions and command compatibility, AnTares source extraction, and disabled
translation. No deployment or live-game validation was performed. After updating
the Cheat UI, run MT for RTK1_Composite and AnTares; normal item translations
already belong to the item phases.
