package com.docgonzolabs.pokelablive

enum class Kind { CARD, SLAB, SEALED, NAME_ONLY }

class Match(
    val kind: Kind,
    val product: Product,
    /** Other close matches, best first. */
    val others: List<Product>,
    /** True when the read is solid enough to show straight away. */
    val strong: Boolean,
    val grader: String? = null,
    val grade: String? = null,
    val numberRead: String? = null,
)

/** Turns the words read off the screen into a product from the price file. */
object Matcher {
    private val GRADER = Regex("\\b(PSA|CGC|BGS|BECKETT|SGC|TAG|ACE|ARS)\\b")
    private val GRADE_WORD = Regex(
        "\\b(GEM\\s*-?\\s*MT|GEM\\s*MINT|PRISTINE|PERFECT|MINT\\+?|NM\\s*-?\\s*MT\\+?|EX\\s*-?\\s*MT\\+?|VG\\s*-?\\s*EX)\\s*(10|[1-9](?:\\.5)?)\\b")
    private val NUMBER = Regex("(?<![A-Z0-9])([A-Z]{0,2}[0-9OISBDLZ]{1,3})\\s?[/|]\\s?([A-Z]{0,2}[0-9OISBDLZ]{2,3})(?![0-9])")
    private val HASH_NUMBER = Regex("#\\s?([A-Z]{0,2}\\d{1,3})\\b")
    private val PREFIXES = setOf("", "TG", "GG", "SV", "RC", "H", "SH", "SL")
    private val SEALED_WORDS = listOf(
        "booster box", "booster display", "elite trainer", "etb", "booster bundle", "booster pack",
        "blister", "collection", "tin", "build & battle", "build and battle", "premium", "sleeved booster",
        "display", "case", "mini tin", "booster", "box")

    fun match(db: PriceDb, lines: List<String>): Match? {
        if (lines.isEmpty()) return null
        val text = lines.joinToString("\n")
        val up = text.uppercase()
        val words = Product.words(text).toHashSet()
        val upWords = words.map { it.uppercase() }.toHashSet()
        val japanese = "JAPANESE" in up || "JPN" in upWords

        // Is this a graded slab label?
        val gw = GRADE_WORD.find(up)
        var grader = GRADER.find(up)?.groupValues?.get(1)?.let { if (it == "BECKETT") "BGS" else it }
        var grade = gw?.groupValues?.get(2)
        if (grade == null && grader != null) {
            grade = Regex("\\b${if (grader == "BGS") "(?:BGS|BECKETT)" else grader}\\s*(10|[1-9](?:\\.5)?)\\b").find(up)?.groupValues?.get(1)
        }
        val slab = (grader != null && (grade != null || "CERT" in up)) || gw != null
        if (slab && grader == null) grader = "PSA"

        // 1. A printed collector number like 120/084 or TG12/TG30.
        val byNum = cardsFromNumbers(db, up)
        if (byNum.isNotEmpty()) {
            val ranked = rank(byNum, words, upWords, japanese)
            val best = ranked[0]
            val nameHit = nameScore(best, words) > 0
            val unique = ranked.size == 1 || score(ranked[0], words, upWords, japanese) > score(ranked[1], words, upWords, japanese)
            return Match(if (slab) Kind.SLAB else Kind.CARD, best, ranked.drop(1).take(4),
                strong = nameHit && unique, grader = if (slab) grader else null, grade = if (slab) grade else null,
                numberRead = best.number)
        }

        // 2. A slab label: "#120" plus the card's name.
        if (slab) {
            val cands = LinkedHashSet<Product>()
            for (m in HASH_NUMBER.findAll(up)) {
                val local = PriceDb.numKey(m.groupValues[1] + "/1")?.substringBefore('/') ?: continue
                db.byLocal[local]?.let { cands.addAll(it) }
            }
            val named = cands.filter { nameScore(it, words) > 0 }
            if (named.isNotEmpty()) {
                val ranked = rank(named, words, upWords, japanese)
                val strong = ranked.size == 1 || score(ranked[0], words, upWords, japanese) > score(ranked[1], words, upWords, japanese)
                return Match(Kind.SLAB, ranked[0], ranked.drop(1).take(4), strong, grader, grade, ranked[0].number)
            }
            nameOnly(db, words, upWords, japanese)?.let { (best, rest) ->
                return Match(Kind.SLAB, best, rest, false, grader, grade, null)
            }
        }

        // 3. Sealed product: box, ETB, bundle, tin, pack.
        val low = text.lowercase()
        if (SEALED_WORDS.any { it in low }) {
            sealed(db, words, low, japanese)?.let { return it }
        }

        // 4. Only the card's name could be read.
        nameOnly(db, words, upWords, japanese)?.let { (best, rest) ->
            return Match(Kind.NAME_ONLY, best, rest, false)
        }
        return null
    }

    private fun fixDigits(s: String): String = buildString {
        for (c in s) append(when (c) { 'O', 'D' -> '0'; 'I', 'L' -> '1'; 'S' -> '5'; 'B' -> '8'; 'Z' -> '2'; else -> c })
    }

    /** Every way the numbers on screen could be read that exists in the price file. */
    private fun cardsFromNumbers(db: PriceDb, up: String): List<Product> {
        val out = LinkedHashSet<Product>()
        for (m in NUMBER.findAll(up)) {
            for (a in variants(m.groupValues[1])) for (b in variants(m.groupValues[2])) {
                val key = PriceDb.numKey("$a/$b") ?: continue
                db.byNumber[key]?.let { out.addAll(it) }
            }
        }
        return out.toList()
    }

    private fun variants(raw: String): List<String> {
        val out = ArrayList<String>(2)
        val m = Regex("^([A-Z]{0,2})(.+)$").find(raw) ?: return out
        val pre = m.groupValues[1]
        val rest = m.groupValues[2]
        if (pre in PREFIXES) {
            val d = fixDigits(rest)
            if (d.all { it.isDigit() }) out.add(pre + d)
        }
        val all = fixDigits(raw)
        if (all.all { it.isDigit() }) out.add(all)
        return out.distinct()
    }

    private fun nameScore(p: Product, words: Set<String>): Int =
        p.nameWords.count { it.length >= 3 && it in words }

    private fun score(p: Product, words: Set<String>, upWords: Set<String>, japanese: Boolean): Double {
        var s = nameScore(p, words) * 2.0
        if (p.setAbbr.isNotEmpty() && p.setAbbr.uppercase() in upWords) s += 2.0
        s += Product.words(p.setName).count { it.length >= 4 && it in words } * 0.5
        if ((p.lang == "JP") == japanese) s += 0.75
        return s
    }

    private fun rank(list: Collection<Product>, words: Set<String>, upWords: Set<String>, japanese: Boolean) =
        list.sortedWith(compareByDescending<Product> { score(it, words, upWords, japanese) }.thenByDescending { it.bestMarket })

    /** Cards whose whole name is on screen. Longer names win ("Mega Darkrai ex" over "Darkrai"). */
    private fun nameOnly(db: PriceDb, words: Set<String>, upWords: Set<String>, japanese: Boolean): Pair<Product, List<Product>>? {
        val cands = HashSet<Product>()
        for (w in words) {
            if (w.length < 3 || w in PriceDb.COMMON) continue
            db.byWord[w]?.let { if (it.size < 4000) cands.addAll(it) }
        }
        if (cands.isEmpty()) return null
        val full = cands.filter { p -> p.nameWords.isNotEmpty() && p.nameWords.all { it in words || it.length < 3 } }
        if (full.isEmpty()) return null
        val longest = full.maxOf { it.nameWords.size }
        val top = full.filter { it.nameWords.size == longest }
        val ranked = rank(top, words, upWords, japanese)
        return ranked[0] to ranked.drop(1).take(6)
    }

    private val TYPE_WORDS = setOf("booster", "box", "display", "elite", "trainer", "bundle", "pack", "blister",
        "collection", "tin", "premium", "build", "battle", "sleeved", "case", "etb", "mini")

    private fun sealed(db: PriceDb, words: Set<String>, low: String, japanese: Boolean): Match? {
        var best: Product? = null
        var bestScore = 0.0
        val scored = ArrayList<Pair<Product, Double>>()
        val etb = "etb" in words
        for (p in db.sealed) {
            val pw = p.nameWords
            if (pw.isEmpty()) continue
            var hitSet = 0
            var hitType = 0
            var miss = 0
            for (w in pw) {
                val present = w in words || (etb && (w == "elite" || w == "trainer"))
                if (w in TYPE_WORDS) { if (present) hitType++ else miss++ }
                else if (w.length >= 3) { if (present) hitSet++ else miss++ }
            }
            if (hitSet == 0 || hitType == 0) continue
            var s = hitSet * 2.0 + hitType - miss * 0.6
            if ((p.lang == "JP") == japanese) s += 0.5
            scored.add(p to s)
            if (s > bestScore) { bestScore = s; best = p }
        }
        val b = best ?: return null
        val rest = scored.filter { it.first !== b }.sortedByDescending { it.second }.take(4).map { it.first }
        val strong = scored.count { it.second >= bestScore - 0.01 } == 1 && bestScore >= 4
        return Match(Kind.SEALED, b, rest, strong)
    }
}
