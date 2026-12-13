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
    /** Read in Korean mode: the card is Korean, the product is its Japanese printing. */
    val korean: Boolean = false,
    /** A CGC label that reads Pristine 10 (sells well above Gem Mint 10). */
    val pristine: Boolean = false,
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

    /**
     * [lang] is the card language picked in the app: auto (English and Japanese),
     * en, jp, kr (Korean cards, matched to their Japanese printing) or cn.
     */
    fun match(db: PriceDb, lines: List<String>, langPicked: String = "auto", setLock: String = ""): Match? {
        if (lines.isEmpty()) return null
        // A picked set decides the language: a Chinese set reads Chinese, a Japanese set reads Japanese
        // (Korean stays Korean, since Korean cards are matched to their Japanese printing).
        val lang = Prefs.effectiveLang(langPicked, setLock)
        val text = lines.joinToString("\n")
        val up = text.uppercase()
        val words = Product.words(text).toHashSet()
        val upWords = words.map { it.uppercase() }.toHashSet()
        val japanese = lang == "jp" || lang == "kr" || "JAPANESE" in up || "JPN" in upWords
        val korean = lang == "kr"
        val langAllow: (Product) -> Boolean = when (lang) {
            "en" -> { p -> p.lang == "EN" }
            "jp", "kr" -> { p -> p.lang == "JP" }
            else -> { p -> !p.isChinese }
        }
        // A set you picked: only cards from that set can match.
        val locked = setLock.isNotEmpty()
        val allow: (Product) -> Boolean = if (locked) { p -> p.setKey == setLock } else langAllow

        // Is this a graded slab label?
        val gw = GRADE_WORD.find(up)
        var grader = GRADER.find(up)?.groupValues?.get(1)?.let { if (it == "BECKETT") "BGS" else it }
        var grade = gw?.groupValues?.get(2)
        if (grade == null && grader != null) {
            grade = Regex("\\b${if (grader == "BGS") "(?:BGS|BECKETT)" else grader}\\s*(10|[1-9](?:\\.5)?)\\b").find(up)?.groupValues?.get(1)
        }
        val slab = (grader != null && (grade != null || "CERT" in up)) || gw != null
        if (slab && grader == null) grader = "PSA"
        val pristine = slab && grader == "CGC" && grade == "10" && "PRISTINE" in up

        if (lang == "cn") return chinese(db, text, up, slab, grader, grade, if (locked) { p -> p.setKey == setLock } else { _ -> true })

        // 1. A printed collector number like 120/084 or TG12/TG30.
        var byNum = cardsFromNumbers(db, up).filter(allow)
        var fullNumber = byNum.isNotEmpty()
        // With a set picked, the number on its own is enough, even if its set total was misread.
        if (byNum.isEmpty() && locked) { byNum = cardsFromLocal(db, up).filter(allow); fullNumber = false }
        if (byNum.isNotEmpty()) {
            val ranked = rank(byNum, words, upWords, japanese)
            val best = ranked[0]
            val nameHit = nameScore(best, words) > 0
            val codeHit = best.setAbbr.isNotEmpty() && best.setAbbr.uppercase() in upWords
            val unique = ranked.size == 1 || score(ranked[0], words, upWords, japanese) > score(ranked[1], words, upWords, japanese)
            // Korean cards print the Japanese set code and number, but no English or Japanese name to confirm with.
            // In a picked set, a whole number that fits one card is enough.
            val strong = unique && (nameHit || (korean && codeHit) || (locked && fullNumber && ranked.size == 1))
            return Match(if (slab) Kind.SLAB else Kind.CARD, best, ranked.drop(1).take(4),
                strong = strong, grader = if (slab) grader else null, grade = if (slab) grade else null,
                numberRead = best.number, korean = korean, pristine = pristine)
        }

        // 2. A slab label: "#120" plus the card's name.
        if (slab) {
            val cands = LinkedHashSet<Product>()
            for (m in HASH_NUMBER.findAll(up)) {
                val local = PriceDb.numKey(m.groupValues[1] + "/1")?.substringBefore('/') ?: continue
                db.byLocal[local]?.let { l -> l.filterTo(cands, allow) }
            }
            val named = cands.filter { nameScore(it, words) > 0 }
            if (named.isNotEmpty()) {
                val ranked = rank(named, words, upWords, japanese)
                val strong = ranked.size == 1 || score(ranked[0], words, upWords, japanese) > score(ranked[1], words, upWords, japanese)
                return Match(Kind.SLAB, ranked[0], ranked.drop(1).take(4), strong, grader, grade, ranked[0].number, korean, pristine)
            }
            nameOnly(db, words, upWords, japanese, allow)?.let { (best, rest) ->
                return Match(Kind.SLAB, best, rest, false, grader, grade, null, korean, pristine)
            }
        }

        // 3. Sealed product: box, ETB, bundle, tin, pack.
        val low = text.lowercase()
        if (!korean && SEALED_WORDS.any { it in low }) {
            sealed(db, words, low, japanese, allow)?.let { return it }
        }

        // 4. Only the card's name could be read.
        nameOnly(db, words, upWords, japanese, allow)?.let { (best, rest) ->
            return Match(Kind.NAME_ONLY, best, rest, false, korean = korean)
        }
        return null
    }

    /**
     * Simplified Chinese cards print a set code like CSV8C and a number like 120/207 in Latin
     * letters, and the name in Chinese. The set code and number together settle it; a number
     * alone needs the name to agree; the name alone gives a range across its printings.
     */
    private fun chinese(db: PriceDb, text: String, up: String, slab: Boolean, grader: String?, grade: String?,
                        allow: (Product) -> Boolean): Match? {
        if (db.cnCount == 0) return null
        val kind = if (slab) Kind.SLAB else Kind.CARD
        val codes = HashSet<String>()
        for (t in up.split(CODE_SPLIT)) {
            if (t.length < 3 || t.none { it.isLetter() } || t.none { it.isDigit() }) continue
            val exact = t.filter { it.isLetterOrDigit() }
            db.cnCodeExact[exact]?.let { codes.add(it) }
            db.cnCodeFuzzy[PriceDb.fuzzyCode(t)]?.let { codes.addAll(it) }
        }
        val compact = Product.compact(text)
        val named = namesIn(db, compact)

        val byCode = LinkedHashSet<Product>()
        val byNum = LinkedHashSet<Product>()
        val locals = LinkedHashSet<String>()
        for (m in NUMBER.findAll(up)) {
            for (a in variants(m.groupValues[1])) {
                val local = PriceDb.numKey("$a/1")?.substringBefore('/') ?: continue
                locals.add(local)
                for (c in codes) db.cnByCodeNum["$c|$local"]?.let { byCode.addAll(it) }
                for (b in variants(m.groupValues[2])) {
                    val key = PriceDb.numKey("$a/$b") ?: continue
                    db.cnByNumber[key]?.let { byNum.addAll(it) }
                }
            }
        }
        // Sets whose printed total isn't known: the number and the name together.
        if (byNum.isEmpty() && named.isNotEmpty()) {
            for (l in locals) db.cnByLocal[l]?.let { list -> list.filterTo(byNum) { it.compactName in named } }
        }
        // A slab label prints "#120"; a lone number may lose its set total.
        if (byCode.isEmpty() && codes.isNotEmpty()) {
            for (m in HASH_NUMBER.findAll(up)) {
                val local = PriceDb.numKey(m.groupValues[1] + "/1")?.substringBefore('/') ?: continue
                for (c in codes) db.cnByCodeNum["$c|$local"]?.let { byCode.addAll(it) }
            }
        }
        byCode.retainAll(allow)
        byNum.retainAll(allow)
        if (byCode.isEmpty() && byNum.isEmpty()) {
            // A picked set: the number on its own.
            for (l in locals) db.cnByLocal[l]?.let { list -> list.filterTo(byNum, allow) }
            if (byNum.size > 1 && byNum.any { it.compactName in named }) byNum.retainAll { it.compactName in named }
        }
        if (byCode.isNotEmpty()) {
            val ranked = byCode.sortedByDescending { if (it.compactName in named) 1 else 0 }
            return Match(kind, ranked[0], (ranked.drop(1) + byNum.filter { it !in byCode }).take(4), strong = ranked.size == 1,
                grader = if (slab) grader else null, grade = if (slab) grade else null, numberRead = ranked[0].number)
        }
        if (byNum.isNotEmpty()) {
            val ranked = byNum.sortedWith(compareByDescending<Product> { if (it.compactName in named) 1 else 0 }.thenByDescending { it.bestMarket })
            val best = ranked[0]
            val nameHit = best.compactName in named
            val unique = ranked.size == 1 || ranked[1].compactName !in named
            return Match(kind, best, ranked.drop(1).take(4), strong = nameHit && unique,
                grader = if (slab) grader else null, grade = if (slab) grade else null, numberRead = best.number)
        }
        if (named.isNotEmpty()) {
            // The longest name read wins ("超级喷火龙X ex" over "喷火龙").
            val longest = named.maxOf { it.length }
            val top = named.filter { it.length == longest }.flatMap { db.cnByName[it] ?: emptyList() }
                .filter(allow).sortedByDescending { it.bestMarket }
            if (top.isNotEmpty()) return Match(if (slab) Kind.SLAB else Kind.NAME_ONLY, top[0], top.drop(1).take(6), false,
                if (slab) grader else null, if (slab) grade else null)
        }
        return null
    }

    private val CODE_SPLIT = Regex("[^A-Z0-9.]+")

    /** Chinese names that appear in what was read. */
    private fun namesIn(db: PriceDb, compact: String): Set<String> {
        val out = HashSet<String>()
        val seen = HashSet<Char>()
        for (ch in compact) {
            if (!seen.add(ch)) continue
            val list = db.cnNames[ch] ?: continue
            for (n in list) if (compact.contains(n)) out.add(n)
        }
        return out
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

    /** Cards whose number on its own (the part before the slash) is on screen. */
    private fun cardsFromLocal(db: PriceDb, up: String): List<Product> {
        val out = LinkedHashSet<Product>()
        for (m in NUMBER.findAll(up)) for (a in variants(m.groupValues[1])) {
            val local = PriceDb.numKey("$a/1")?.substringBefore('/') ?: continue
            db.byLocal[local]?.let { out.addAll(it) }
        }
        for (m in HASH_NUMBER.findAll(up)) {
            val local = PriceDb.numKey(m.groupValues[1] + "/1")?.substringBefore('/') ?: continue
            db.byLocal[local]?.let { out.addAll(it) }
        }
        return out.toList()
    }

    /**
     * The same card in another set, when you pick a set for a card already on screen:
     * same number and name first, then same name, then same number.
     */
    fun inSet(db: PriceDb, p: Product, setKey: String): Product? {
        if (p.setKey == setKey) return p
        val local = (PriceDb.numKey(p.number) ?: PriceDb.numKey("${p.number}/1"))?.substringBefore('/')
        val name = Product.baseName(p.name).lowercase()
        val inSet = db.products.filter { it.setKey == setKey }
        fun loc(x: Product) = (PriceDb.numKey(x.number) ?: PriceDb.numKey("${x.number}/1"))?.substringBefore('/')
        return inSet.firstOrNull { local != null && loc(it) == local && Product.baseName(it.name).lowercase() == name }
            ?: inSet.filter { Product.baseName(it.name).lowercase() == name }.maxByOrNull { it.bestMarket }
            ?: inSet.firstOrNull { local != null && loc(it) == local }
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
    private fun nameOnly(db: PriceDb, words: Set<String>, upWords: Set<String>, japanese: Boolean,
                         allow: (Product) -> Boolean): Pair<Product, List<Product>>? {
        val cands = HashSet<Product>()
        for (w in words) {
            if (w.length < 3 || w in PriceDb.COMMON) continue
            db.byWord[w]?.let { if (it.size < 4000) it.filterTo(cands, allow) }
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

    private fun sealed(db: PriceDb, words: Set<String>, low: String, japanese: Boolean, allow: (Product) -> Boolean): Match? {
        var best: Product? = null
        var bestScore = 0.0
        val scored = ArrayList<Pair<Product, Double>>()
        val etb = "etb" in words
        for (p in db.sealed) {
            if (!allow(p)) continue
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
