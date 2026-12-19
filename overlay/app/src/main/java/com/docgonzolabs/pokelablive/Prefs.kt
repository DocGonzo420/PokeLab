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

    /** Show the CGC 9 and CGC 10 estimates under a card's price. */
    var showGraded: Boolean
        get() = sp.getBoolean("showGraded", true)
        set(v) = sp.edit().putBoolean("showGraded", v).apply()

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
    /** Card show: a Korean card's value, as a % of its Japanese printing's price (there's no Korean price source). */
    var showKoreanPercent: Int
        get() = sp.getInt("showKorean", 100)
        set(v) = sp.edit().putInt("showKorean", v.coerceIn(10, 200)).apply()
    var showMaxPercent: Int
        get() = sp.getInt("showMax", 85)
        set(v) = sp.edit().putInt("showMax", v.coerceIn(10, 200)).apply()

    /** Card show camera: the stack you're pricing, as JSON, so it survives closing the app. */
    var showStack: String
        get() = sp.getString("showStack", "[]") ?: "[]"
        set(v) = sp.edit().putString("showStack", v).apply()

    /**
     * A set you picked by hand ("" = any set): language and set name, as in [Product.setKey].
     * Reads then only match cards from this set, in the camera and the overlay.
     */
    var setLock: String
        get() = sp.getString("setLock", "") ?: ""
        set(v) = sp.edit().putString("setLock", v).apply()

    /** The language reads use: the picked set's language when a set is picked. */
    val readLang: String get() = effectiveLang(cardLang, setLock)

    companion object {
        /** A picked set decides the language; Korean stays Korean, since Korean cards match their Japanese printing. */
        fun effectiveLang(lang: String, setLock: String): String = when (setLock.substringBefore('|', "")) {
            "CN" -> "cn"
            "JP" -> if (lang == "kr") "kr" else "jp"
            "EN" -> "en"
            else -> lang
        }
        /** Short name of a picked set for a button: its code, or the start of its name. */
        fun setLabel(setLock: String, db: PriceDb?): String {
            if (setLock.isEmpty()) return "Any set"
            val info = db?.setInfo(setLock)
            val name = setLock.substringAfter('|')
            return info?.abbr?.takeIf { it.isNotBlank() }?.uppercase() ?: if (name.length > 16) name.take(15) + "…" else name
        }
        val LANGS = listOf("auto", "en", "jp", "kr", "cn")
        fun langLabel(l: String) = when (l) { "en" -> "EN"; "jp" -> "JP"; "kr" -> "KR"; "cn" -> "CN"; else -> "Auto" }
        fun langName(l: String) = when (l) {
            "en" -> "English"; "jp" -> "Japanese"; "kr" -> "Korean"; "cn" -> "Chinese (Simplified)"; else -> "Auto (English and Japanese)"
        }
    }
}
