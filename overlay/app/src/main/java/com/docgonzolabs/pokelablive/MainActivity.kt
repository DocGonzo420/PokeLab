package com.docgonzolabs.pokelablive

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.util.Locale

/** The setup screen: permissions, price file, settings and Start. */
class MainActivity : Activity() {

    private lateinit var prefs: Prefs
    private lateinit var overlayStep: Button
    private lateinit var startBtn: Button
    private lateinit var priceInfo: TextView
    private lateinit var updateBtn: Button
    private lateinit var setBtn: Button
    private lateinit var clearSetBtn: Button
    private lateinit var setInfo: TextView
    private var downloading = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        setContentView(buildUi())
    }

    override fun onResume() {
        super.onResume()
        refresh()
        // Keep the price file fresh in the background.
        if (!downloading && PriceDb.ageHours(this) > 12) updatePrices(quiet = true)
        else if (PriceDb.current == null) Thread { PriceDb.load(this); runOnUiThread { refresh() } }.start()
    }

    private fun refresh() {
        val lock = prefs.setLock
        setBtn.text = if (lock.isEmpty()) "Pick a set" else "Set: ${lock.substringAfter('|')}"
        setInfo.text = if (lock.isEmpty()) "Any set: cards from every set can match."
            else "Only cards from ${lock.substringAfter('|')} match, in the camera and the overlay. Pick Any set in the list to go back."
        clearSetBtn.visibility = if (lock.isEmpty()) android.view.View.GONE else android.view.View.VISIBLE
        val canDraw = Settings.canDrawOverlays(this)
        overlayStep.text = if (canDraw) "✓ Allowed to show over other apps" else "1. Allow showing over other apps"
        overlayStep.isEnabled = !canDraw
        startBtn.text = if (OverlayService.running) "Stop the overlay" else "Start the overlay"
        val db = PriceDb.current
        val age = PriceDb.ageHours(this)
        priceInfo.text = when {
            downloading -> "Downloading today's prices…"
            db != null -> "${String.format(Locale.US, "%,d", db.products.size)} cards and sealed products, priced ${db.builtAt.replace('T', ' ')} " +
                "(${if (age < 1) "under an hour" else "${age.toInt()} h"} ago on this phone)."
            age < Double.MAX_VALUE -> "Prices saved on this phone, loading…"
            else -> "No prices on this phone yet. Tap Update prices."
        }
        updateBtn.isEnabled = !downloading
    }

    private fun updatePrices(quiet: Boolean) {
        downloading = true
        refresh()
        Thread {
            val err = PriceDb.download(this)
            if (err != null && PriceDb.current == null) PriceDb.load(this)
            runOnUiThread {
                downloading = false
                refresh()
                if (err != null && !quiet) priceInfo.text = err
            }
        }.start()
    }

    private fun startOrStop() {
        if (OverlayService.running) {
            startService(Intent(this, OverlayService::class.java).setAction(OverlayService.ACTION_STOP))
            startBtn.postDelayed({ refresh() }, 400)
            return
        }
        if (!Settings.canDrawOverlays(this)) { askOverlay(); return }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 3)
            return
        }
        askCapture()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 3) askCapture()
    }

    private fun askOverlay() {
        startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
    }

    private fun askCapture() {
        val mpm = getSystemService(MediaProjectionManager::class.java)
        // Ask for the whole screen, so the scan area lines up with what you see.
        val intent = if (Build.VERSION.SDK_INT >= 34) mpm.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
            else mpm.createScreenCaptureIntent()
        @Suppress("DEPRECATION") startActivityForResult(intent, 9)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != 9) return
        if (resultCode != RESULT_OK || data == null) { priceInfo.text = "Screen capture wasn't allowed, so the overlay can't read the stream."; return }
        val svc = Intent(this, OverlayService::class.java)
            .putExtra(OverlayService.EXTRA_CODE, resultCode)
            .putExtra(OverlayService.EXTRA_DATA, data)
        startForegroundService(svc)
        // Go back to whatever was open before, such as the Whatnot app.
        moveTaskToBack(true)
    }

    // ---------- Layout ----------

    private fun label(t: String, size: Float = 14f, color: Int = 0xFFE6E8EC.toInt(), bold: Boolean = false) = TextView(this).apply {
        text = t; textSize = size; setTextColor(color); if (bold) typeface = Typeface.DEFAULT_BOLD
        setPadding(0, dp(4f), 0, dp(4f)); setLineSpacing(0f, 1.15f)
    }

    private fun bigButton(t: String, primary: Boolean, onClick: () -> Unit) = Button(this).apply {
        text = t; isAllCaps = false; textSize = 16f
        setTextColor(if (primary) 0xFF14181F.toInt() else Color.WHITE)
        background = rounded(if (primary) 0xFFFFCB05.toInt() else 0xFF2A3040.toInt(), dp(12f).toFloat())
        setPadding(dp(16f), dp(14f), dp(16f), dp(14f))
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(10f) }
        setOnClickListener { onClick() }
    }

    private fun field(hint: String, value: String, number: Boolean, onChange: (String) -> Unit) = EditText(this).apply {
        setText(value); this.hint = hint; textSize = 15f
        setTextColor(Color.WHITE); setHintTextColor(0xFF6B7280.toInt())
        inputType = if (number) InputType.TYPE_CLASS_NUMBER else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        background = rounded(0xFF1C212B.toInt(), dp(10f).toFloat())
        setPadding(dp(12f), dp(12f), dp(12f), dp(12f))
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(4f) }
        addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun afterTextChanged(s: Editable?) { onChange(s?.toString() ?: "") }
        })
    }

    private fun section(t: String) = label(t, 13f, 0xFFFFCB05.toInt(), true).apply { setPadding(0, dp(22f), 0, dp(2f)) }

    private fun buildUi(): View {
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20f), dp(28f), dp(20f), dp(40f))
        }
        col.addView(label("Poke Lab Live", 26f, Color.WHITE, true))
        col.addView(label("Shows a Pokemon card, slab or sealed product's market value on top of a live stream, a moment after it's on screen. At a card show, the camera does the same for cards in front of you.", 14f, 0xFFB8BEC8.toInt()))

        col.addView(section("SET UP"))
        overlayStep = bigButton("1. Allow showing over other apps", false) { askOverlay() }
        col.addView(overlayStep)
        startBtn = bigButton("Start the overlay", true) { startOrStop() }
        col.addView(startBtn)
        col.addView(label("When Android asks what to share, choose the entire screen. The phone then shows that it's recording the screen. Nothing is saved or sent anywhere: the words are read on this phone.", 12.5f, 0xFF8A8F98.toInt()))

        col.addView(section("CARD SHOW"))
        col.addView(bigButton("Open the card show camera", false) { startActivity(Intent(this, ShowActivity::class.java)) })
        col.addView(label("Point the phone's camera at a card, slab label or sealed box and its value shows, with what to offer. Uses the same prices, saved on this phone, so it works without signal on a show floor.", 12.5f, 0xFF8A8F98.toInt()))

        col.addView(section("WHICH SET"))
        setBtn = bigButton("Pick a set", false) { SetPickerActivity.open(this) }
        col.addView(setBtn)
        clearSetBtn = bigButton("Use any set", false) { prefs.setLock = ""; refresh() }
        col.addView(clearSetBtn)
        setInfo = label("", 12.5f, 0xFF8A8F98.toInt())
        col.addView(setInfo)

        col.addView(section("PRICES"))
        priceInfo = label("", 13.5f)
        col.addView(priceInfo)
        updateBtn = bigButton("Update prices now", false) { updatePrices(quiet = false) }
        col.addView(updateBtn)
        col.addView(label("TCGplayer market, low and mid for English and Japanese cards and sealed (via tcgcsv.com), and Cardmarket for English cards (via pokemontcg.io), rebuilt every day. Simplified Chinese cards come from a free community list that names each one's English printing. Prices are kept on the phone, so a lookup needs no internet and takes no time.", 12.5f, 0xFF8A8F98.toInt()))

        col.addView(section("SETTINGS"))
        col.addView(label("Max bid, as a % of the value", 13.5f))
        col.addView(field("80", prefs.maxBidPercent.toString(), true) { it.toIntOrNull()?.let { v -> prefs.maxBidPercent = v } })
        col.addView(label("Card show: your opening offer, as a % of the value", 13.5f).apply { setPadding(0, dp(12f), 0, dp(2f)) })
        col.addView(field("75", prefs.showOfferPercent.toString(), true) { it.toIntOrNull()?.let { v -> prefs.showOfferPercent = v } })
        col.addView(label("Card show: the most you'd pay, as a % of the value", 13.5f).apply { setPadding(0, dp(12f), 0, dp(2f)) })
        col.addView(field("85", prefs.showMaxPercent.toString(), true) { it.toIntOrNull()?.let { v -> prefs.showMaxPercent = v } })
        col.addView(label("Card show: Korean cards, value as a % of the Japanese price", 13.5f).apply { setPadding(0, dp(12f), 0, dp(2f)) })
        col.addView(field("100", prefs.showKoreanPercent.toString(), true) { it.toIntOrNull()?.let { v -> prefs.showKoreanPercent = v } })
        col.addView(label("There's no Korean price source, so a Korean card is valued from its Japanese printing. Lower this if Korean cards sell for less where you buy.", 12.5f, 0xFF8A8F98.toInt()))
        col.addView(label("PriceCharting API token (optional, for graded slab prices)", 13.5f).apply { setPadding(0, dp(12f), 0, dp(2f)) })
        col.addView(field("Paste your token", prefs.priceChartingToken, false) { prefs.priceChartingToken = it })
        col.addView(label("Without it, a CGC 9 or CGC 10 slab shows the CGC estimate below, and other slabs show the raw card's price. PriceCharting's API comes with their paid plan.", 12.5f, 0xFF8A8F98.toInt()))
        col.addView(label("CGC 9 and 10 estimates", 13.5f).apply { setPadding(0, dp(12f), 0, dp(2f)) })
        val gradedBtn = bigButton("", false) {}
        fun paintGraded() { gradedBtn.text = if (prefs.showGraded) "Showing CGC estimates · tap to hide" else "CGC estimates hidden · tap to show" }
        gradedBtn.setOnClickListener { prefs.showGraded = !prefs.showGraded; paintGraded() }
        paintGraded()
        col.addView(gradedBtn)
        col.addView(label(
            "Under each card's price: what it might sell for in a CGC 9 and a CGC 10 slab, worked out from its raw near-mint price and the set's age. " +
            "They're estimates, not sales: no free source has graded sales. In spot checks against real CGC sales, recent cards came out within about 20% (often a little low on hot new sets); older cards (2010 and before) can be far off. " +
            "A CGC 9 or 10 slab uses the estimate as its value and max bid. Not shown for Korean or Chinese cards, whose price is another printing's.",
            12.5f, 0xFF8A8F98.toInt()))
        col.addView(label("How often to read the screen", 13.5f).apply { setPadding(0, dp(12f), 0, dp(2f)) })
        val speeds = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val options = listOf("Fastest" to 120, "Fast" to 200, "Battery saver" to 450)
        val chips = ArrayList<TextView>()
        fun paint() = chips.forEachIndexed { i, c ->
            val on = prefs.scanIntervalMs == options[i].second
            c.background = rounded(if (on) 0xFFFFCB05.toInt() else 0xFF2A3040.toInt(), dp(16f).toFloat())
            c.setTextColor(if (on) 0xFF14181F.toInt() else Color.WHITE)
        }
        for ((name, ms) in options) {
            val c = label(name, 13.5f, Color.WHITE, true).apply {
                gravity = Gravity.CENTER
                setPadding(dp(14f), dp(8f), dp(14f), dp(8f))
                setOnClickListener { prefs.scanIntervalMs = ms; paint() }
            }
            chips.add(c)
            speeds.addView(c, LinearLayout.LayoutParams(-2, -2).apply { marginEnd = dp(8f) })
        }
        paint()
        col.addView(speeds)

        col.addView(label("Card language on the stream", 13.5f).apply { setPadding(0, dp(12f), 0, dp(2f)) })
        val langRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val langChips = ArrayList<TextView>()
        fun paintLang() = langChips.forEachIndexed { i, c ->
            val on = prefs.cardLang == Prefs.LANGS[i]
            c.background = rounded(if (on) 0xFFFFCB05.toInt() else 0xFF2A3040.toInt(), dp(16f).toFloat())
            c.setTextColor(if (on) 0xFF14181F.toInt() else Color.WHITE)
        }
        val langNames = mapOf("auto" to "Auto", "en" to "English", "jp" to "Japanese", "kr" to "Korean", "cn" to "Chinese")
        for (l in Prefs.LANGS) {
            val c = label(langNames[l] ?: l, 13.5f, Color.WHITE, true).apply {
                gravity = Gravity.CENTER
                setPadding(dp(14f), dp(8f), dp(14f), dp(8f))
                setOnClickListener { prefs.cardLang = l; paintLang() }
            }
            langChips.add(c)
            langRow.addView(c, LinearLayout.LayoutParams(-2, -2).apply { marginEnd = dp(8f) })
        }
        paintLang()
        col.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(langRow) })
        col.addView(label(
            "Auto reads English and Japanese cards. Korean cards print the Japanese set code and number, so they show the Japanese printing's price, for reference. " +
            "Chinese reads Simplified Chinese cards (set codes like CSV8C) and shows the English printing's price, for reference: no free source prices Chinese cards. " +
            "Neither reference price gets a max bid. You can also switch language on the price card while the overlay runs.",
            12.5f, 0xFF8A8F98.toInt()))

        col.addView(section("HOW TO USE IT"))
        col.addView(label(
            "1. Start the overlay, then open the stream.\n" +
            "2. Tap Move box and drag the yellow dots so the box covers where the seller holds up cards. Tap Done.\n" +
            "3. Drag the price card somewhere outside the box, away from the bid button.\n" +
            "4. When a card's number (like 120/084), a slab label or a box's name is readable, the price shows. The box flashes green on a new read.\n" +
            "5. Tap the price card to see other close matches and pick the right one.\n" +
            "6. If the seller is showing Korean or Chinese cards, tap the language button on the price card (Auto, EN, JP, KR, CN).\n" +
            "7. If the seller is opening one set, or a number is hard to read, tap Set on the price card and pick the set. Only cards from that set match until you pick Any set.\n\n" +
            "At a card show: tap Open the card show camera and hold the card inside the frame, filling it. Tap the picture to focus, Light for the flash in a dim hall, and the NM button to set the card's condition (LP, MP, HP, DMG lower the value like Con Mode). Hold keeps the card on screen while you talk. Add to stack adds it to a running total for a pile or a trade. Going through a binder or a box from one set? Tap the set button at the top (Any set) and pick it, so only that set's cards match.\n\n" +
            "Reads work best when the seller holds the card close and still. A card held far away, at an angle or in glare may only give its name, and then you'll see the price range across its printings.",
            13.5f))

        col.addView(label("Not affiliated with The Pokemon Company, Nintendo, TCGplayer, Cardmarket, PriceCharting or Whatnot.", 11f, 0xFF6B7280.toInt()).apply { setPadding(0, dp(24f), 0, 0) })

        return ScrollView(this).apply { addView(col); setBackgroundColor(0xFF111318.toInt()) }
    }
}
