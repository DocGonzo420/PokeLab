package com.docgonzolabs.pokelablive

import kotlin.math.max
import kotlin.math.pow

/**
 * Rough CGC 9 and CGC 10 values, worked out from the raw near-mint price and how
 * old the card is. There's no free source of graded sales, so these are estimates,
 * not sales prices, and the app always labels them that way.
 *
 * How it was set (Dec 2026): era multipliers from published raw-to-graded tables,
 * then checked against real CGC sales on PriceCharting's public card pages, e.g.
 * - Mega Darkrai ex 120/084 (Pitch Black), raw $124: CGC 9 $159, CGC 10 about $400
 * - Exeggcute 192 (Surging Sparks), raw $7.63: CGC 9 about $15, CGC 10 about $25
 * - Umbreon ex 161 (Prismatic Evolutions), raw $930: CGC 9.5 $850 to $977
 * - Base Set Magneton, raw $13: CGC 9 about $95; Base Set Mewtwo, raw $28: CGC 9 $170 to $275
 * Older cards spread much wider, because few raw old cards would ever grade 9 or 10.
 *
 * The multiple shrinks as the raw price grows (a $5 card in a slab is mostly the slab
 * and the grading fee; a $900 card in a CGC 9 sells for about what it does raw), and
 * each grade has a floor near what a slab of a cheap card sells for.
 */
object Graded {
    class Estimate(
        val cgc9: Double,
        val cgc10: Double,
        /** Old cards: the estimate is much less certain. */
        val rough: Boolean,
    ) {
        /** CGC's Pristine 10 sells well above its Gem Mint 10. One sale seen: about 3x. */
        val pristine: Double get() = cgc10 * 2.5
    }

    private class Era(val m9: Double, val m10: Double, val slope: Double, val rough: Boolean)

    private fun era(year: Int): Era = when {
        year in 1996..2003 -> Era(7.0, 35.0, 0.15, true)     // WOTC and e-Card
        year in 2004..2010 -> Era(2.5, 9.0, 0.15, true)      // EX, DP, Platinum, HGSS
        year in 2011..2019 -> Era(1.6, 4.0, 0.12, false)     // BW, XY, Sun & Moon
        else -> Era(1.3, 3.2, 0.08, false)                   // Sword & Shield onward, or unknown
    }

    /** [raw] is the near-mint price of the printing shown. Null for sealed product or no price. */
    fun of(p: Product, raw: Double?): Estimate? {
        if (p.sealed || raw == null || raw.isNaN() || raw <= 0.0) return null
        val e = era(p.year)
        // Multiple at a $10 card, easing off as the card gets dearer.
        val ease = (max(raw, 1.0) / 10.0).pow(-e.slope)
        val m9 = max(0.85, e.m9 * ease)
        val m10 = max(1.5, e.m10 * ease)
        val c9 = max(14.0, raw * m9)
        val c10 = max(max(22.0, raw * m10), c9 * 1.4)
        return Estimate(round(c9), round(c10), e.rough)
    }

    /** One short line for the price card, like "CGC 9 ~$134 · CGC 10 ~$330 (estimates)". */
    fun line(e: Estimate): String =
        "CGC 9 ~${money(e.cgc9)} · CGC 10 ~${money(e.cgc10)} · ${if (e.rough) "rough estimate (older card)" else "estimate"}"

    /**
     * The estimate for a CGC slab of grade 9 or 10, or null for other graders and grades.
     * Returns the value and its label.
     */
    fun forSlab(e: Estimate, grader: String?, grade: String?, pristine: Boolean): Pair<Double, String>? {
        if (grader != "CGC") return null
        return when (grade) {
            "10" -> if (pristine) e.pristine to "CGC Pristine 10 estimate (very rough)"
                    else e.cgc10 to "CGC 10 estimate"
            "9" -> e.cgc9 to "CGC 9 estimate"
            else -> null
        }
    }

    private fun round(v: Double): Double = when {
        v >= 1000 -> Math.round(v / 10.0) * 10.0
        v >= 100 -> Math.round(v).toDouble()
        else -> Math.round(v * 2.0) / 2.0
    }
}
