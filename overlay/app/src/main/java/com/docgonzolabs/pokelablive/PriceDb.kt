package com.docgonzolabs.pokelablive

import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.GZIPInputStream

/** One TCGplayer price row: a printing such as Holofoil or Reverse Holofoil. */
class Price(val sub: String, val market: Double?, val low: Double?, val mid: Double?)

class Product(
    val lang: String,          // EN, JP or CN (Simplified Chinese)
    val id: Long,              // TCGplayer product id (negative for Chinese cards, which have none)
    val name: String,
    val number: String,        // "120/084", empty for sealed
    val rarity: String,
    val setAbbr: String,
    val setName: String,
    val sealed: Boolean,
    val prices: List<Price>,
    val cardmarket: DoubleArray?, // euros: trend, avg7, avg30, low (NaN when missing)
    val url: String,
    /** Chinese cards: the English printing whose prices this row carries, as name|set|number. */
    val ref: String = "",
    /** The year the set came out (0 when the price file doesn't say). Drives the graded estimates. */
    val year: Int = 0,
) {
    /** Chinese cards have no price of their own; the prices are the English printing's. */
    val isChinese: Boolean get() = lang == "CN"

    /** For Chinese cards: the English printing's name, set and number. */
    val refParts: List<String> by lazy { if (ref.isEmpty()) emptyList() else ref.split('|') }

    /** Whitespace-free, NFKC-folded, lower-case name, for finding Chinese names in what was read. */
    val compactName: String by lazy { compact(name) }

    /** Lower-case words of the name, without TCGplayer's extras. */
    val nameWords: List<String> by lazy { words(baseName(name)) }

    /** The printing to lead with: holo first, then normal, then the dearest. */
    val mainPrice: Price? by lazy {
        val order = listOf("Holofoil", "Normal", "1st Edition Holofoil", "Unlimited Holofoil", "1st Edition")
        order.firstNotNullOfOrNull { o -> prices.firstOrNull { it.sub == o && (it.market ?: it.mid) != null } }
            ?: prices.maxByOrNull { it.market ?: it.mid ?: 0.0 }
    }

    val bestMarket: Double get() = mainPrice?.market ?: mainPrice?.mid ?: 0.0

    /** Which set this is in, for locking reads to one set: language and set name. */
    val setKey: String get() = "$lang|$setName"

    companion object {
        fun baseName(n: String): String =
            n.replace(Regex("\\s*\\(.*?\\)"), "").replace(Regex("\\s*-\\s*[A-Z]{0,3}\\d+/.*$"), "").trim()

        private val COMPACT_DROP = Regex("[\\s・·.,'’`\\-]+")
        fun compact(s: String): String =
            java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFKC).lowercase().replace(COMPACT_DROP, "")

        fun words(s: String): List<String> =
            s.lowercase().replace('é', 'e').split(Regex("[^a-z0-9']+")).filter { it.isNotEmpty() }
    }
}

/**
 * Every price, kept in memory and indexed so a lookup takes well under a
 * millisecond. The file is rebuilt every day on GitHub and downloaded here.
 */
class PriceDb private constructor(
    val builtAt: String,
    val eurToUsd: Double,
    val products: List<Product>,
) {
    /** "120/84" (leading zeros dropped) to cards with that number. */
    val byNumber = HashMap<String, MutableList<Product>>()
    /** "120" to cards with that number, for slab labels that print "#120". */
    val byLocal = HashMap<String, MutableList<Product>>()
    /** Word to cards whose name has it, for a name-only read. */
    val byWord = HashMap<String, MutableList<Product>>()
    val sealed = ArrayList<Product>()

    /** One set in the price file, for the set picker. */
    class SetInfo(val key: String, val lang: String, val name: String, val abbr: String, val cards: Int, val order: Long)

    /** Every set, newest first within each language (newer sets have higher product ids). */
    val sets: List<SetInfo> by lazy {
        class Acc(val p: Product) { var cards = 0; var order = Long.MIN_VALUE }
        val m = LinkedHashMap<String, Acc>()
        for (p in products) {
            if (p.setName.isEmpty()) continue
            val a = m.getOrPut(p.setKey) { Acc(p) }
            if (!p.sealed) a.cards++
            val o = if (p.isChinese) -p.id else p.id
            if (o > a.order) a.order = o
        }
        val langOrder = mapOf("EN" to 0, "JP" to 1, "CN" to 2)
        m.values.map { SetInfo(it.p.setKey, it.p.lang, it.p.setName, it.p.setAbbr, it.cards, it.order) }
            .sortedWith(compareBy<SetInfo> { langOrder[it.lang] ?: 3 }.thenByDescending { it.order })
    }

    fun setInfo(key: String): SetInfo? = if (key.isEmpty()) null else sets.firstOrNull { it.key == key }

    // Simplified Chinese cards, kept apart so they only match in Chinese mode.
    val cnCount: Int
    /** "CSV8C|120" to the card with that set code and number. */
    val cnByCodeNum = HashMap<String, MutableList<Product>>()
    val cnByNumber = HashMap<String, MutableList<Product>>()
    val cnByLocal = HashMap<String, MutableList<Product>>()
    /** Set codes as printed, and with look-alike letters and digits folded together. */
    val cnCodeExact = HashMap<String, String>()
    val cnCodeFuzzy = HashMap<String, MutableSet<String>>()
    /** Chinese names by their first character, longest first. */
    val cnNames = HashMap<Char, MutableList<String>>()
    val cnByName = HashMap<String, MutableList<Product>>()

    init {
        var cn = 0
        for (p in products) {
            if (p.isChinese) { cn++; indexChinese(p); continue }
            if (p.sealed) { sealed.add(p); continue }
            val key = numKey(p.number)
            if (key != null) {
                byNumber.getOrPut(key) { ArrayList(2) }.add(p)
                byLocal.getOrPut(key.substringBefore('/')) { ArrayList(4) }.add(p)
            } else {
                // Promos print a number with no set total, like 090.
                numKey("${p.number}/1")?.let { byLocal.getOrPut(it.substringBefore('/')) { ArrayList(4) }.add(p) }
            }
            for (w in p.nameWords.toSet()) {
                if (w.length < 3 || w in COMMON) continue
                byWord.getOrPut(w) { ArrayList(4) }.add(p)
            }
        }
        cnCount = cn
        for (l in cnNames.values) l.sortByDescending { it.length }
    }

    private fun indexChinese(p: Product) {
        val code = p.setAbbr.uppercase()
        val key = numKey(p.number)
        val local = key?.substringBefore('/') ?: numKey("${p.number}/1")?.substringBefore('/')
        if (local != null) {
            cnByLocal.getOrPut(local) { ArrayList(4) }.add(p)
            if (code.isNotEmpty()) cnByCodeNum.getOrPut("$code|$local") { ArrayList(1) }.add(p)
        }
        if (key != null) cnByNumber.getOrPut(key) { ArrayList(2) }.add(p)
        val exact = code.filter { it.isLetterOrDigit() }
        if (exact.length >= 2 && exact !in cnCodeExact) {
            cnCodeExact[exact] = code
            cnCodeFuzzy.getOrPut(fuzzyCode(code)) { HashSet(2) }.add(code)
        }
        val n = p.compactName
        if (n.length >= 2) {
            val list = cnByName.getOrPut(n) { ArrayList(2) }
            if (list.isEmpty()) cnNames.getOrPut(n[0]) { ArrayList(4) }.add(n)
            list.add(p)
        }
    }

    companion object {
        // Version 2 of the file adds Simplified Chinese cards (the first app version reads pokeprices.tsv.gz).
        const val URL_DATA = "https://github.com/DocGonzo420/PokeLab/releases/download/price-data/pokeprices-v2.tsv.gz"
        private const val FILE = "pokeprices-v2.tsv.gz"

        /** A set code with letters and digits a text reader mixes up folded together (CSV8C, C5V8C ...). */
        fun fuzzyCode(s: String): String = buildString {
            for (c in s.uppercase()) if (c.isLetterOrDigit()) append(when (c) { '0' -> 'O'; '1' -> 'I'; '5' -> 'S'; '8' -> 'B'; '2' -> 'Z'; else -> c })
        }
        val COMMON = setOf("the", "and", "ex", "gx", "vmax", "vstar", "box", "pack", "booster", "of", "trainer", "energy")

        @Volatile var current: PriceDb? = null
            private set

        fun file(ctx: Context) = File(ctx.filesDir, FILE)

        fun ageHours(ctx: Context): Double {
            val f = file(ctx)
            return if (f.exists()) (System.currentTimeMillis() - f.lastModified()) / 3_600_000.0 else Double.MAX_VALUE
        }

        /** Download today's file. Returns null when it worked, or what went wrong. */
        fun download(ctx: Context): String? {
            val tmp = File(ctx.cacheDir, "$FILE.part")
            return try {
                val conn = URL(URL_DATA).openConnection() as HttpURLConnection
                conn.connectTimeout = 15000
                conn.readTimeout = 60000
                conn.instanceFollowRedirects = true
                conn.setRequestProperty("User-Agent", "PokeLabLive/1.0")
                if (conn.responseCode != 200) return "The price file isn't there yet (HTTP ${conn.responseCode})."
                conn.inputStream.use { inp -> FileOutputStream(tmp).use { inp.copyTo(it) } }
                // Check it reads before replacing the old file.
                val db = parse(tmp)
                if (db.products.size < 1000) return "The price file looks broken."
                val f = file(ctx)
                if (!tmp.renameTo(f)) { tmp.copyTo(f, overwrite = true); tmp.delete() }
                current = db
                null
            } catch (e: Exception) {
                "Couldn't download prices: ${e.message}"
            }
        }

        /** Load the saved file into memory. */
        fun load(ctx: Context): PriceDb? {
            current?.let { return it }
            val f = file(ctx)
            if (!f.exists()) return null
            return try { parse(f).also { current = it } } catch (e: Exception) { null }
        }

        private val NUM_PART = Regex("^([A-Z]*)(\\d{1,4})([A-Z]*)$")

        fun numKey(number: String): String? {
            val parts = number.uppercase().replace(" ", "").split("/")
            if (parts.size != 2) return null
            val out = ArrayList<String>(2)
            for (p in parts) {
                val m = NUM_PART.find(p) ?: return null
                out.add(m.groupValues[1] + m.groupValues[2].toInt() + m.groupValues[3])
            }
            return out.joinToString("/")
        }

        private fun d(s: String): Double? = if (s.isEmpty()) null else s.toDoubleOrNull()

        private fun parse(f: File): PriceDb {
            var built = ""
            var fx = 1.08
            val list = ArrayList<Product>(90000)
            var cnId = 0L
            GZIPInputStream(f.inputStream(), 1 shl 16).bufferedReader().useLines { lines ->
                for (line in lines) {
                    if (line.startsWith("#v")) {
                        val h = line.split('\t')
                        built = h.getOrElse(1) { "" }
                        fx = h.getOrNull(2)?.toDoubleOrNull() ?: fx
                        continue
                    }
                    val c = line.split('\t')
                    if (c.size < 10) continue
                    val prices = c[8].split(';').mapNotNull { s ->
                        val x = s.split('|')
                        if (x.size < 4) null else Price(x[0], d(x[1]), d(x[2]), d(x[3]))
                    }
                    val cm = if (c[9].isEmpty()) null else c[9].split('|').map { d(it) ?: Double.NaN }.toDoubleArray()
                    // Chinese cards have no product id of their own; give each a unique one.
                    val id = if (c[0] == "CN") --cnId else c[1].toLongOrNull() ?: 0
                    list.add(Product(c[0], id, c[2], c[3], c[4], c[5], c[6], c[7] == "S",
                        prices, cm, c.getOrElse(10) { "" }, c.getOrElse(11) { "" },
                        c.getOrNull(12)?.toIntOrNull() ?: 0))
                }
            }
            return PriceDb(built, fx, list)
        }
    }
}
