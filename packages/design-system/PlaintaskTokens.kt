// Plaintask — generated from tokens.json by build-tokens.mjs. Do not edit.
// Holds: each colour as 0xAARRGGBB for light and for dark; spacing, radius and sizes in dp; each type size, a name
// that starts with text, in sp at the default text size.
// CSS only, not in this file: shadow-1, shadow-2, shadow-3, size-control-line, size-tab-min, size-sidebar-max, size-title-share, size-shortcut-keys, size-shortcut-column, size-text-min, size-list-min, size-pinned-min, size-count-digits, size-day-min, size-day-picker-head-line, root-text-size, root-system-text-size, breakpoint-compact, breakpoint-short, inset-top, inset-right, inset-bottom, inset-left, font-sans, font-mono.
package com.airshiplabs.plaintask.tokens

data class PlaintaskColor(val light: Long, val dark: Long)

object PlaintaskTokens {
    val bg = PlaintaskColor(light = 0xFFEEF0F3, dark = 0xFF0B0C0E)
    val surface = PlaintaskColor(light = 0xFFFFFFFF, dark = 0xFF17181A)
    val surface2 = PlaintaskColor(light = 0xFFE2E5EA, dark = 0xFF222326)
    val line = PlaintaskColor(light = 0x170B0C0E, dark = 0x1AEEF0F3)
    val ink = PlaintaskColor(light = 0xFF0B0C0E, dark = 0xFFEEF0F3)
    val muted = PlaintaskColor(light = 0xFF5D6470, dark = 0xFF9A9CA1)
    val accent = PlaintaskColor(light = 0xFF1F2DE6, dark = 0xFF8A93FF)
    val onAccent = PlaintaskColor(light = 0xFFFFFFFF, dark = 0xFF0B0C0E)
    val accentSoft = PlaintaskColor(light = 0x171F2DE6, dark = 0x248A93FF)
    val warn = PlaintaskColor(light = 0xFFA4400D, dark = 0xFFF0A267)
    val danger = PlaintaskColor(light = 0xFFB42318, dark = 0xFFFF8A80)
    val onDanger = PlaintaskColor(light = 0xFFFFFFFF, dark = 0xFF0B0C0E)
    val scrim = PlaintaskColor(light = 0x520B0C0E, dark = 0x80000000)
    const val space1: Double = 4.0
    const val space2: Double = 8.0
    const val space3: Double = 12.0
    const val space4: Double = 16.0
    const val space5: Double = 24.0
    const val space6: Double = 32.0
    const val radiusSm: Double = 6.0
    const val radiusMd: Double = 10.0
    const val radiusLg: Double = 14.0
    const val radiusSheet: Double = 20.0
    const val radiusPill: Double = 999.0
    const val sizeCheck: Double = 22.0
    const val sizeTarget: Double = 48.0
    const val sizeSidebar: Double = 220.0
    const val sizeFab: Double = 56.0
    const val sizeFabGap: Double = 20.0
    const val sizeToastGap: Double = 20.0
    const val sizeIcon: Double = 16.0
    const val sizeIconLg: Double = 24.0
    const val sizeIconFab: Double = 26.0
    const val sizeIconBack: Double = 20.0
    const val sizeHeaderLarge: Double = 92.0
    const val sizeGrabber: Double = 36.0
    const val sizeChip: Double = 28.0
    const val sizeDay: Double = 32.0
    const val sizeWeekday: Double = 24.0
    const val sizeDayPicker: Double = 252.0
    const val textLargeTitle: Double = 32.0
    const val textViewTitle: Double = 30.0
    const val textTitle: Double = 22.0
    const val textHeadline: Double = 17.0
    const val textBody: Double = 14.0
    const val textCallout: Double = 12.5
    const val textCaption: Double = 11.0
    const val textTabLabel: Double = 10.5
    const val textTag: Double = 11.0
}
