package com.docgonzolabs.pokelablive

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.text.Editable
import android.text.InputType
import android.text.TextUtils
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.widget.BaseAdapter
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import androidx.activity.ComponentActivity

/**
 * Pick which set the cards are from. Reads then only match cards from that set,
 * in the card show camera and the stream overlay, until you pick "Any set".
 */
class SetPickerActivity : ComponentActivity() {

    companion object {
        fun open(ctx: Context) {
            val i = Intent(ctx, SetPickerActivity::class.java)
            if (ctx !is android.app.Activity) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(i)
        }
    }

    private lateinit var prefs: Prefs
    private lateinit var search: EditText
    private lateinit var status: TextView
    private lateinit var list: ListView
    private val langChips = LinkedHashMap<String, TextView>()
    private var langFilter = ""          // "" = all languages, else EN / JP / KR / CN (KR lists the Japanese sets)
    private var all: List<PriceDb.SetInfo> = emptyList()
    private var shownSets: List<PriceDb.SetInfo> = emptyList()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        langFilter = when {
            prefs.cardLang == "kr" && prefs.setLock.substringBefore('|', "") in listOf("", "JP") -> "KR"
            else -> when (prefs.setLock.substringBefore('|', "").ifEmpty { prefs.cardLang }) {
                "EN", "en" -> "EN"; "JP", "jp" -> "JP"; "CN", "cn" -> "CN"; else -> ""
            }
        }
        setContentView(buildUi())
        val db = PriceDb.current
        if (db != null) setSets(db) else {
            status.text = "Loading the card list…"
            Thread {
                val d = PriceDb.load(this)
                runOnUiThread {
                    if (d != null) setSets(d)
                    else status.text = "No price file yet. Open Poke Lab Live and tap Update prices now."
                }
            }.start()
        }
    }

    private fun setSets(db: PriceDb) {
        all = db.sets
        filter()
    }

    private fun filter() {
        val q = search.text.toString().trim().lowercase()
        val words = q.split(Regex("\\s+")).filter { it.isNotEmpty() }
        shownSets = all.filter { s ->
            (langFilter.isEmpty() || s.lang == langFilter || (langFilter == "KR" && s.lang == "JP")) &&
                words.all { w -> s.name.lowercase().contains(w) || s.abbr.lowercase() == w || s.abbr.lowercase().startsWith(w) }
        }
        for ((k, v) in langChips) styleChip(v, k == langFilter)
        val cur = prefs.setLock
        status.text = when {
            all.isEmpty() -> status.text
            cur.isEmpty() -> "Now: any set. ${shownSets.size} sets shown."
            else -> "Now: ${cur.substringAfter('|')} (${if (cur.startsWith("JP|") && prefs.cardLang == "kr") "Korean" else cur.substringBefore('|')}). ${shownSets.size} sets shown." +
                if (langFilter == "KR") " Korean sets use the Japanese set code and card numbers, so pick the Japanese name." else ""
        }
        (list.adapter as BaseAdapter).notifyDataSetChanged()
    }

    private fun choose(key: String) {
        // Korean cards are matched to their Japanese printing: picking from the Korean list reads Korean cards.
        if (key.startsWith("JP|")) {
            if (langFilter == "KR") prefs.cardLang = "kr"
            else if (langFilter == "JP" && prefs.cardLang == "kr") prefs.cardLang = "jp"
        }
        prefs.setLock = key
        finish()
    }

    // ---------- Views ----------

    private fun text(size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        textSize = size; setTextColor(color)
        if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
    }

    private fun styleChip(v: TextView, on: Boolean) {
        v.background = rounded(if (on) 0xFFFFCB05.toInt() else 0x33FFFFFF, dp(16f).toFloat())
        v.setTextColor(if (on) 0xFF14181F.toInt() else Color.WHITE)
    }

    private fun chip(label: String, onClick: () -> Unit) = text(13.5f, Color.WHITE, true).apply {
        text = label
        gravity = Gravity.CENTER
        setPadding(dp(14f), dp(8f), dp(14f), dp(8f))
        background = rounded(0x33FFFFFF, dp(16f).toFloat())
        setOnClickListener { onClick() }
    }

    private fun buildUi(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xFF14181F.toInt())
            setPadding(dp(16f), dp(12f), dp(16f), 0)
        }
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        head.addView(text(20f, Color.WHITE, true).apply { text = "Which set?" }, LinearLayout.LayoutParams(0, -2, 1f))
        head.addView(chip("Done") { finish() })
        root.addView(head)
        root.addView(text(13f, 0xFFB8BEC8.toInt()).apply {
            text = "Pick the set the cards are from. The camera and the overlay will only match cards from it, which helps when the number is hard to read. Pick Any set to go back."
            setPadding(0, dp(6f), 0, dp(10f))
        })

        search = EditText(this).apply {
            hint = "Search sets, like Surging Sparks or SSP"
            setHintTextColor(0xFF8A8F98.toInt()); setTextColor(Color.WHITE)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            isSingleLine = true
            background = rounded(0x22FFFFFF, dp(10f).toFloat())
            setPadding(dp(12f), dp(10f), dp(12f), dp(10f))
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: Editable?) { filter() }
            })
        }
        root.addView(search, LinearLayout.LayoutParams(-1, -2))

        val chips = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(10f), 0, dp(6f)) }
        for ((k, label) in listOf("" to "All", "EN" to "English", "JP" to "Japanese", "KR" to "Korean", "CN" to "Chinese")) {
            val c = chip(label) { langFilter = k; filter() }
            langChips[k] = c
            chips.addView(c, LinearLayout.LayoutParams(-2, -2).apply { marginEnd = dp(6f) })
        }
        root.addView(HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(chips) })

        status = text(12f, 0xFF8A8F98.toInt()).apply { setPadding(0, 0, 0, dp(6f)) }
        root.addView(status)

        val anyRow = row("Any set", "Match cards from every set (the usual way)", prefs.setLock.isEmpty())
        anyRow.setOnClickListener { choose("") }
        root.addView(anyRow, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(6f) })

        list = ListView(this).apply {
            divider = android.graphics.drawable.ColorDrawable(Color.TRANSPARENT)
            dividerHeight = dp(6f)
            adapter = object : BaseAdapter() {
                override fun getCount() = shownSets.size
                override fun getItem(i: Int) = shownSets[i]
                override fun getItemId(i: Int) = i.toLong()
                override fun getView(i: Int, convert: View?, parent: ViewGroup?): View {
                    val s = shownSets[i]
                    val langName = when {
                        langFilter == "KR" -> "Korean (same code and numbers as Japanese)"
                        s.lang == "EN" -> "English"; s.lang == "JP" -> "Japanese"; s.lang == "CN" -> "Chinese"; else -> s.lang
                    }
                    val code = if (s.abbr.isNotBlank()) "${s.abbr.uppercase()} · " else ""
                    return row(s.name, "$code$langName · ${s.cards} cards", s.key == prefs.setLock)
                }
            }
            setOnItemClickListener { _, _, i, _ -> choose(shownSets[i].key) }
        }
        root.addView(list, LinearLayout.LayoutParams(-1, 0, 1f))

        // Android 15 draws under the status and navigation bars.
        root.setOnApplyWindowInsetsListener { _, insets ->
            val (top, bottom) = if (Build.VERSION.SDK_INT >= 30) {
                val b = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
                b.top to b.bottom
            } else {
                @Suppress("DEPRECATION")
                insets.systemWindowInsetTop to insets.systemWindowInsetBottom
            }
            root.setPadding(dp(16f), dp(12f) + top, dp(16f), bottom)
            insets
        }
        return root
    }

    private fun row(title: String, sub: String, picked: Boolean): View = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(12f), dp(10f), dp(12f), dp(10f))
        background = rounded(if (picked) 0x33FFCB05 else 0x14FFFFFF, dp(10f).toFloat(), if (picked) dp(1f) else 0, 0xFFFFCB05.toInt())
        addView(text(15f, if (picked) 0xFFFFCB05.toInt() else Color.WHITE, true).apply {
            text = if (picked) "✓ $title" else title
            maxLines = 2; ellipsize = TextUtils.TruncateAt.END
        })
        addView(text(12f, 0xFFB8BEC8.toInt()).apply { text = sub })
    }
}
