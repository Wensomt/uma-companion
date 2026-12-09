// SPDX-License-Identifier: MPL-2.0
// Schema definitions adapted from Werseter/umadump, game_structs/enums.py
// and output_validation.jq. See THIRD-PARTY.md.

export const SuccessionCharaPosition = Object.freeze({
  SELF: 1,
  FIRST_1: 10,
  FIRST_2: 20,
  SECOND_1_1: 11,
  SECOND_1_2: 12,
  SECOND_2_1: 21,
  SECOND_2_2: 22,
});

export const exportArrayFields = Object.freeze({
  'trained_chara_data.json': ['trained_chara', 'trained_chara_array'],
  'support_card_data.json': ['support_card_list'],
  'card_data.json': ['card_list'],
});
