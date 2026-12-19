package org.impact.member

import android.app.*
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.*
import android.widget.*
import org.json.*
import java.util.concurrent.Executors

fun JSONObject.str(key: String) = if (isNull(key)) "" else optString(key)
fun JSONArray.rows() = (0 until length()).mapNotNull { optJSONObject(it) }
fun JSONObject.list(key: String) = optJSONArray(key)?.rows().orEmpty()
fun obj(vararg pairs: Pair<String, Any>) = JSONObject().apply { pairs.forEach { put(it.first,it.second) } }
fun caption(key: String) = key.replace(Regex("([a-z])([A-Z])"), "$1 $2").replaceFirstChar { it.uppercase() }

class MemberActivity : Activity() {
    private val worker = Executors.newSingleThreadExecutor()
    private val api = Portal.active
    private lateinit var content: LinearLayout
    private lateinit var panel: LinearLayout
    private lateinit var progress: ProgressBar
    private lateinit var scroll: ScrollView
    private val history = mutableListOf<() -> Unit>()
    private var pendingDownload: Pair<String,Boolean>? = null
    private var generation = 0
    private var busy = false
    private val navy = Color.rgb(18,46,82)
    private val blue = Color.rgb(15,83,149)
    private fun dp(i: Int) = (i * resources.displayMetrics.density).toInt()
    private fun column() = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (api == null) { setResult(RESULT_OK); finish(); return }
        val root = column()
        root.setBackgroundColor(Color.rgb(241,246,251))
        root.setOnApplyWindowInsetsListener { _, i ->
            root.setPadding(i.systemWindowInsetLeft,i.systemWindowInsetTop,i.systemWindowInsetRight,i.systemWindowInsetBottom)
            i
        }
        panel = LinearLayout(this).apply { setBackgroundColor(navy) }
        root.addView(panel)
        fun nav(title: String, action: () -> Unit) {
            panel.addView(Button(this).apply {
                text = title
                isAllCaps = false
                setTextColor(Color.WHITE)
                setBackgroundColor(navy)
                setOnClickListener { if (!busy) action() }
            }, LinearLayout.LayoutParams(0,dp(50),1f))
        }
        nav("Back") { back() }
        nav("Home") { finish() }
        nav("Refresh") { refresh() }
        progress = ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal).apply { isIndeterminate = true }
        root.addView(progress,-1,dp(4))
        content = column().apply { setPadding(dp(16),dp(12),dp(16),dp(36)) }
        scroll = ScrollView(this).apply { addView(content) }
        root.addView(scroll,-1,-1)
        setContentView(root)
        open(intent.getStringExtra("title").orEmpty()) { feature(intent.getStringExtra("route").orEmpty()) }
    }

    fun open(title: String, draw: MemberActivity.() -> Unit) {
        history.add {
            generation++
            content.removeAllViews()
            panel = content
            scroll.scrollTo(0,0)
            label(title,25)
            draw()
        }
        refresh()
    }
    fun refresh() = history.last().invoke()
    private fun back() {
        if (busy) return
        if (history.size <= 1) finish() else {
            history.removeAt(history.lastIndex)
            refresh()
        }
    }
    @Deprecated("Activity back navigation")
    override fun onBackPressed() = back()
    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }

    fun label(value: String, size: Int = 16) {
        if (value.isBlank()) return
        panel.addView(TextView(this).apply {
            text = value
            textSize = size.toFloat()
            setTextColor(if (size >= 18) navy else Color.rgb(51,73,96))
            paint.isFakeBoldText = size >= 18
            setPadding(0,dp(5),0,dp(5))
            setTextIsSelectable(true)
        })
    }
    fun block(draw: MemberActivity.() -> Unit) {
        val parent = panel
        panel = column().apply {
            setPadding(dp(14),dp(10),dp(14),dp(12))
            background = GradientDrawable().apply { cornerRadius = dp(14).toFloat(); setColor(Color.WHITE) }
        }
        parent.addView(panel,LinearLayout.LayoutParams(-1,-2).apply { topMargin = dp(12) })
        draw()
        panel = parent
    }
    fun button(title: String, click: () -> Unit) {
        panel.addView(Button(this).apply {
            text = title
            isAllCaps = false
            setTextColor(Color.WHITE)
            backgroundTintList = android.content.res.ColorStateList.valueOf(blue)
            setOnClickListener { if (!busy) click() }
        })
    }
    fun field(name: String, value: String = "", secret: Boolean = false): EditText {
        label(name,14)
        return EditText(this).apply {
            isSaveEnabled = false
            if (secret) inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setText(value)
            panel.addView(this)
        }
    }
    fun check(name: String, initial: Boolean) = CheckBox(this).apply {
        text = name
        isChecked = initial
        panel.addView(this)
    }
    fun select(title: String, values: List<String>): Spinner {
        label(title,14)
        return Spinner(this).apply {
            adapter = ArrayAdapter(this@MemberActivity,android.R.layout.simple_spinner_dropdown_item,values)
            panel.addView(this,-1,dp(52))
        }
    }
    fun show(row: JSONObject, keys: String) {
        keys.split(" ").forEach { key ->
            val v = row.optJSONArray(key)?.join(", ")?.replace("\"","") ?: row.str(key)
            if (v.isNotBlank()) label(caption(key) + " · " + v)
        }
    }
    private fun <T> task(work: Portal.() -> T, done: (T) -> Unit) {
        val current = generation
        busy = true
        progress.visibility = View.VISIBLE
        worker.execute {
            val result = runCatching { api!!.work() }
            runOnUiThread {
                if (isDestroyed || isFinishing || generation != current) return@runOnUiThread
                busy = false
                progress.visibility = View.INVISIBLE
                result.fold(done) { e ->
                    if (e is Portal.Failure && e.status == 401 && e.message?.contains("password",true) != true) {
                        setResult(RESULT_OK)
                        finish()
                    } else AlertDialog.Builder(this).setTitle("Request failed")
                        .setMessage((e as? Portal.Failure)?.message ?: "Check the connection and try again.")
                        .setPositiveButton("OK",null).show()
                }
            }
        }
    }
    fun load(path: String, done: (JSONObject) -> Unit) = task({
        when (val data = get(path)) {
            is JSONObject -> data
            else -> obj("items" to data)
        }
    }, done)

    fun submit(title: String, path: String, verb: String = "POST", pop: Boolean = false,
               data: () -> JSONObject = { JSONObject() }) {
        button(title) {
            AlertDialog.Builder(this).setTitle(title).setMessage("Confirm this change?")
                .setNegativeButton("Cancel",null).setPositiveButton("Confirm") { _,_ ->
                    val body = data()
                    task({ send(path,verb,body) }) {
                        Toast.makeText(this,"Saved",Toast.LENGTH_SHORT).show()
                        if (pop) back() else refresh()
                    }
                }.show()
        }
    }

    fun checkout(path: String) {
        val key = java.util.UUID.randomUUID().toString()
        button("Continue to payment provider") {
            task({ json("$path/payment-intents",obj("key" to key)).str("checkoutUrl") }) { url ->
                val target = Uri.parse(url)
                if (target.scheme == "https" && !target.host.isNullOrBlank()) {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW,target)) }
                        .onFailure { Toast.makeText(this,"No browser available",Toast.LENGTH_SHORT).show() }
                } else Toast.makeText(this,"Payment link unavailable",Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun loadTicket(base: String, id: String) {
        task({ json("$base/tickets/$id",JSONObject()) }) { pass ->
            show(pass,"participant category reservedSeats")
            pass.list("sessions").forEach { show(it,"title startsAt room") }
            save("Save QR pass","$base/passes/$id/png","Event-pass.png","image/png",true)
            image("$base/passes/$id/png",true)
        }
    }

    fun image(path: String, post: Boolean = false) {
        val view = ImageView(this).apply { adjustViewBounds = true }
        panel.addView(view)
        task({
            val bytes = file(path,post)
            android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size)
        }) { view.setImageBitmap(it) }
    }

    fun choosePhoto() {
        startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            type = "image/*"
            putExtra(Intent.EXTRA_MIME_TYPES,arrayOf("image/jpeg","image/png"))
            addCategory(Intent.CATEGORY_OPENABLE)
        },2)
    }

    fun save(title: String, path: String, name: String, mime: String = "application/pdf", post: Boolean = false) {
        button(title) {
            pendingDownload = path to post
            startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                type = mime
                addCategory(Intent.CATEGORY_OPENABLE)
                putExtra(Intent.EXTRA_TITLE,name)
            },1)
        }
    }
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        super.onActivityResult(request,result,data)
        if (request == 2) {
            val photo = data?.data ?: return
            if (result == RESULT_OK) AlertDialog.Builder(this).setTitle("Replace profile photo?")
                .setNegativeButton("Cancel",null).setPositiveButton("Upload") { _,_ ->
                    task({
                        val mime = contentResolver.getType(photo).orEmpty()
                        val bytes = checkNotNull(contentResolver.openInputStream(photo)).use { input ->
                            val buffer = ByteArray(204801)
                            var size = 0
                            while (size < buffer.size) {
                                val n = input.read(buffer,size,buffer.size-size)
                                if (n <= 0) break
                                size += n
                            }
                            buffer.copyOf(size)
                        }
                        if (mime !in listOf("image/jpeg","image/png") || bytes.size !in 1..204800)
                            throw Portal.Failure(0,"Choose a PNG or JPEG up to 200 KB.")
                        uploadPhoto(bytes,mime)
                    }) { refresh() }
                }.show()
            return
        }
        val download = pendingDownload ?: return
        pendingDownload = null
        val uri = data?.data ?: return
        if (result == RESULT_OK) task({ checkNotNull(contentResolver.openOutputStream(uri)).use { saveTo(download.first,download.second,it) } }) {
            Toast.makeText(this,"File saved",Toast.LENGTH_SHORT).show()
        }
    }

    fun feed(title: String, path: String, search: Boolean = false, key: String = "items",
             cursor: Boolean = false, render: MemberActivity.(JSONObject) -> Unit) {
        fun page(number: Int, term: String, after: String) {
            val query = mutableListOf<String>()
            if (!cursor) query.add("page=$number")
            if (after.isNotEmpty()) query.add("after=" + Uri.encode(after))
            if (search) {
                val input = field("Search",term)
                button("Search") { open(title) { page(1,input.text.toString(),"") } }
                query.add("search=" + Uri.encode(term))
            }
            val suffix = if (query.isEmpty()) "" else query.joinToString("&",if ('?' in path) "&" else "?")
            load(path + suffix) { response ->
                val items = response.list(key)
                if (items.isEmpty()) label("No records to show.")
                items.forEach { row -> block { render(row) } }
                val next = response.str("next").ifEmpty {
                    if (cursor && items.size == 50) items.last().str("id") else ""
                }
                if (next.isNotEmpty() || response.optBoolean("hasMore") || (key == "clubs" && items.size == 50) ||
                    items.isNotEmpty() && (number-1) * response.optInt("pageSize",if (path.startsWith("/membership/me/club-members")) 50 else 20) + items.size < response.optInt("total")) {
                    button("Next page") { open(title) { page(number+1,term,next) } }
                }
            }
        }
        page(1,"","")
    }
}
