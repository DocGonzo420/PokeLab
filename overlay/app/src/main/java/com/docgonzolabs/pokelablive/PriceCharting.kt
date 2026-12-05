package com.docgonzolabs.pokelablive

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Graded prices from PriceCharting's official API. Only used when you paste
 * your own PriceCharting API token in settings (it's part of their paid plan).
 * Results are kept for the session, and calls stay under their 1 per second limit.
 */
object PriceCharting {
    class Graded(val title: String, val ungraded: Double?, val prices: Map<String, Double>)

    private val cache = HashMap<Long, Graded?>()
    @Volatile private var lastCall = 0L

    fun cached(p: Product): Graded? = synchronized(cache) { cache[p.id] }
    fun has(p: Product): Boolean = synchronized(cache) { cache.containsKey(p.id) }

    /** Blocking; call off the main thread. */
    fun lookup(token: String, p: Product): Graded? {
        synchronized(cache) { if (cache.containsKey(p.id)) return cache[p.id] }
        val wait = 1100 - (System.currentTimeMillis() - lastCall)
        if (wait > 0) Thread.sleep(wait)
        lastCall = System.currentTimeMillis()
        val local = p.number.substringBefore('/').trimStart('0')
        val q = buildString {
            append("pokemon ")
            if (p.lang == "JP") append("japanese ")
            append(Product.baseName(p.name)); append(' ')
            if (local.isNotEmpty()) { append('#'); append(local); append(' ') }
            append(p.setName.substringAfter(": "))
        }
        val result = try {
            val url = "https://www.pricecharting.com/api/product?t=${URLEncoder.encode(token, "UTF-8")}&q=${URLEncoder.encode(q, "UTF-8")}"
            val conn = URL(url).openConnection() as HttpURLConnection
            conn.connectTimeout = 4000
            conn.readTimeout = 5000
            if (conn.responseCode != 200) null else {
                val j = JSONObject(conn.inputStream.bufferedReader().readText())
                if (j.optString("status") != "success") null else {
                    fun c(k: String): Double? = if (j.has(k) && !j.isNull(k) && j.optInt(k) > 0) j.optInt(k) / 100.0 else null
                    val m = LinkedHashMap<String, Double>()
                    c("cib-price")?.let { m["7"] = it }
                    c("new-price")?.let { m["8"] = it }
                    c("graded-price")?.let { m["9"] = it }
                    c("box-only-price")?.let { m["9.5"] = it }
                    c("manual-only-price")?.let { m["PSA 10"] = it }
                    c("bgs-10-price")?.let { m["BGS 10"] = it }
                    c("condition-17-price")?.let { m["CGC 10"] = it }
                    c("condition-18-price")?.let { m["SGC 10"] = it }
                    c("condition-21-price")?.let { m["TAG 10"] = it }
                    Graded(j.optString("product-name"), c("loose-price"), m)
                }
            }
        } catch (e: Exception) { null }
        synchronized(cache) { cache[p.id] = result }
        return result
    }

    /** The price for this grade, if PriceCharting has one. */
    fun priceFor(g: Graded, grader: String?, grade: String?): Pair<String, Double>? {
        if (grade == null) return null
        if (grade == "10") {
            val key = when (grader) { "BGS" -> "BGS 10"; "CGC" -> "CGC 10"; "SGC" -> "SGC 10"; "TAG" -> "TAG 10"; else -> "PSA 10" }
            return (g.prices[key] ?: g.prices["PSA 10"])?.let { "$key" to it }
        }
        val whole = grade.substringBefore('.')
        val key = if (grade == "9.5") "9.5" else whole
        return g.prices[key]?.let { "Grade $grade" to it }
    }
}
