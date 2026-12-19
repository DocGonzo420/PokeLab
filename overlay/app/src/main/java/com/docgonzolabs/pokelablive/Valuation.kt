package com.docgonzolabs.pokelablive

/**
 * What one match is worth, worked out the same way the stream overlay does it,
 * for the card show camera. [value] is the number to plan around; [reference]
 * means it's another printing's price (Korean and Chinese cards), and
 * [unsure] means the number wasn't readable, so it's the cheapest printing.
 */
class Valuation(
    val tag: String,
    val title: String,
    val sub: String,
    val value: Double?,
    val shown: String,
    val label: String,
    val sources: String,
    val reference: Boolean,
    val unsure: Boolean,
    /** True when condition matters (a raw card, not a slab or sealed). */
    val raw: Boolean,
    /** "CGC 9 ~$… · CGC 10 ~$… · estimate", or empty. */
    val graded: String = "",
    /** A Korean card: valued from its Japanese printing, so it gets offers and counts in stack totals. */
    val korean: Boolean = false,
) {
    companion object {
        fun of(m: Match, prefs: Prefs): Valuation {
            val db = PriceDb.current
            val fx = db?.eurToUsd ?: 1.08
            val p = m.product
            val main = p.mainPrice
            val cm = p.cardmarket
            fun cmUsd(i: Int): Double? = cm?.getOrNull(i)?.takeIf { !it.isNaN() }?.times(fx)

            val ref = p.isChinese || m.korean
            val langTag = when { p.isChinese -> "CN"; m.korean -> "KR"; p.lang == "JP" -> "JP"; else -> "" }
            val tag = when (m.kind) {
                Kind.CARD -> if (langTag.isNotEmpty()) "$langTag CARD" else "CARD"
                Kind.SLAB -> (listOfNotNull(m.grader, m.grade).joinToString(" ").ifEmpty { "SLAB" }) + if (ref) " $langTag" else ""
                Kind.SEALED -> "SEALED"
                Kind.NAME_ONLY -> if (ref) "$langTag NAME ONLY" else "NAME ONLY"
            }
            val sub = listOf(p.setName, p.number, p.rarity,
                when { p.isChinese -> "Chinese (Simplified)"; m.korean -> "Korean card · Japanese set"; p.lang == "JP" -> "Japanese"; else -> "" })
                .filter { it.isNotEmpty() }.joinToString(" · ")

            var value: Double? = main?.market ?: main?.mid ?: cmUsd(0)
            // Graded estimates come from the near-mint price, so work them out before anything changes value.
            // Not for Korean or Chinese cards, whose price is another printing's.
            val est = if (ref || m.kind == Kind.SEALED) null else Graded.of(p, value)
            var label = if (main?.market != null) "TCGplayer market · ${main.sub}" else if (main?.mid != null) "TCGplayer mid · ${main.sub}" else "Cardmarket trend"
            var range: String? = null
            var unsure = false
            if (p.isChinese) {
                val r = p.refParts
                val en = r.getOrNull(0)?.let { Product.baseName(it) }.orEmpty()
                label = when {
                    value != null -> "English printing's price, for reference: $en${r.getOrNull(2)?.takeIf { it.isNotEmpty() }?.let { " $it" } ?: ""}"
                    en.isNotEmpty() -> "No price source for Chinese cards. English printing: $en"
                    else -> "No price source for Chinese cards"
                }
            } else if (m.korean) {
                // No Korean price source: value it from the Japanese printing, at the % set on the setup screen.
                val k = prefs.showKoreanPercent
                if (value != null && k != 100) value = value * k / 100.0
                label = when {
                    value == null -> "No price found"
                    k == 100 -> "From the Japanese printing's price (no Korean price source)"
                    else -> "$k% of the Japanese printing's price (no Korean price source)"
                }
            }

            if (m.kind == Kind.NAME_ONLY) {
                val all = (listOf(p) + m.others).filter { Product.baseName(it.name).equals(Product.baseName(p.name), true) }
                val vals = all.map { it.bestMarket }.filter { it > 0 }
                if (vals.size > 1) {
                    range = "${money(vals.min())} – ${money(vals.max())}"
                    value = vals.min()
                    unsure = true
                    label = "Number not readable · ${all.size} printings · tap Other matches"
                }
            }
            if (m.kind == Kind.SLAB && !p.isChinese) {
                val g = PriceCharting.cached(p)
                val gp = g?.let { PriceCharting.priceFor(it, m.grader, m.grade) }
                val slabEst = est?.let { Graded.forSlab(it, m.grader, m.grade, m.pristine) }
                when {
                    gp != null -> { value = gp.second; label = "PriceCharting ${gp.first} · raw ${money(main?.market)}" + if (m.korean) " · Japanese printing" else "" }
                    slabEst != null -> { label = "${slabEst.second} from raw ${money(value)}, not a sales price"; value = slabEst.first }
                    prefs.priceChartingToken.isEmpty() -> label = "Raw card price · graded prices need a PriceCharting token"
                    g == null && !PriceCharting.has(p) -> label = "Raw card price · getting graded price…"
                    else -> label = "Raw card price · no graded price found"
                }
            }

            val bits = ArrayList<String>()
            main?.low?.let { bits.add("Low ${money(it)}") }
            main?.mid?.let { bits.add("Mid ${money(it)}") }
            cmUsd(0)?.let { bits.add("CM ${money(it)}") }
            cmUsd(2)?.let { bits.add("CM 30d ${money(it)}") }
            val otherPrintings = p.prices.filter { it !== main && (it.market ?: it.mid) != null }
            if (m.kind == Kind.CARD && otherPrintings.isNotEmpty()) {
                bits.add(otherPrintings.joinToString(" · ") { "${short(it.sub)} ${money(it.market ?: it.mid)}" })
            }

            return Valuation(
                tag = tag,
                title = Product.baseName(p.name),
                sub = sub,
                value = value,
                shown = range ?: if (value == null && ref) "—" else money(value),
                label = label,
                sources = bits.joinToString(" · "),
                reference = ref,
                unsure = unsure,
                raw = m.kind == Kind.CARD || m.kind == Kind.NAME_ONLY,
                graded = if (est == null || unsure) "" else Graded.line(est),
                korean = m.korean && !p.isChinese,
            )
        }

        private fun short(sub: String) = when (sub) {
            "Reverse Holofoil" -> "Reverse"
            "Holofoil" -> "Holo"
            "1st Edition Holofoil" -> "1st Ed holo"
            else -> sub
        }
    }
}

/** Condition of a raw card, as a share of the near-mint price (the same steps as Con Mode). */
enum class Condition(val label: String, val factor: Double) {
    NM("NM", 1.0), LP("LP", 0.85), MP("MP", 0.70), HP("HP", 0.50), DMG("DMG", 0.35);

    fun next(): Condition = entries[(ordinal + 1) % entries.size]
}
