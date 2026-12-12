package com.docgonzolabs.pokelablive

import android.content.Context

/** Small wrapper around the app's saved settings. */
class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("pokelablive", Context.MODE_PRIVATE)

    /** Your highest bid as a share of the value, shown as "Max bid". */
    var maxBidPercent: Int
        get() = sp.getInt("maxBid", 80)
        set(v) = sp.edit().putInt("maxBid", v.coerceIn(10, 200)).apply()

    /** Optional PriceCharting API token, for graded (slab) prices. */
    var priceChartingToken: String
        get() = sp.getString("pcToken", "") ?: ""
        set(v) = sp.edit().putString("pcToken", v.trim()).apply()

    /** Scan area, as fractions of the screen. */
    var boxLeft: Float
        get() = sp.getFloat("boxL", 0.08f)
        set(v) = sp.edit().putFloat("boxL", v).apply()
    var boxTop: Float
        get() = sp.getFloat("boxT", 0.18f)
        set(v) = sp.edit().putFloat("boxT", v).apply()
    var boxWidth: Float
        get() = sp.getFloat("boxW", 0.84f)
        set(v) = sp.edit().putFloat("boxW", v).apply()
    var boxHeight: Float
        get() = sp.getFloat("boxH", 0.42f)
        set(v) = sp.edit().putFloat("boxH", v).apply()

    /** Where the price card sits, in pixels from the top left. */
    var cardX: Int
        get() = sp.getInt("cardX", 24)
        set(v) = sp.edit().putInt("cardX", v).apply()
    var cardY: Int
        get() = sp.getInt("cardY", 120)
        set(v) = sp.edit().putInt("cardY", v).apply()

    /** How often the screen is read, in milliseconds. */
    var scanIntervalMs: Int
        get() = sp.getInt("interval", 200)
        set(v) = sp.edit().putInt("interval", v.coerceIn(100, 1000)).apply()

    /** Which cards the stream shows: auto (English and Japanese), en, jp, kr or cn. */
    var cardLang: String
        get() = (sp.getString("cardLang", "auto") ?: "auto").takeIf { it in LANGS } ?: "auto"
        set(v) = sp.edit().putString("cardLang", v).apply()

    /** Card show camera: your opening offer and the most you'd pay, as % of the value (Con Mode's defaults). */
    var showOfferPercent: Int
        get() = sp.getInt("showOffer", 75)
        set(v) = sp.edit().putInt("showOffer", v.coerceIn(10, 200)).apply()
    var showMaxPercent: Int
        get() = sp.getInt("showMax", 85)
        set(v) = sp.edit().putInt("showMax", v.coerceIn(10, 200)).apply()

    /** Card show camera: the stack you're pricing, as JSON, so it survives closing the app. */
    var showStack: String
        get() = sp.getString("showStack", "[]") ?: "[]"
        set(v) = sp.edit().putString("showStack", v).apply()

    companion object {
        val LANGS = listOf("auto", "en", "jp", "kr", "cn")
        fun langLabel(l: String) = when (l) { "en" -> "EN"; "jp" -> "JP"; "kr" -> "KR"; "cn" -> "CN"; else -> "Auto" }
        fun langName(l: String) = when (l) {
            "en" -> "English"; "jp" -> "Japanese"; "kr" -> "Korean"; "cn" -> "Chinese (Simplified)"; else -> "Auto (English and Japanese)"
        }
    }
}
