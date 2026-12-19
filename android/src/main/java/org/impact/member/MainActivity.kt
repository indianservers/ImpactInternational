package org.impact.member

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.text.InputType.*

import android.widget.*
import java.net.URI
import java.util.concurrent.Executors
import org.json.JSONObject

class MainActivity : Activity() {
    private val worker = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getPreferences(MODE_PRIVATE) }
    private lateinit var portal: Portal
    private lateinit var panel: LinearLayout
    private lateinit var status: TextView
    private var pending: ByteArray? = null
    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(26), dp(38), dp(26), dp(32))
        }
        setContentView(ScrollView(this).apply {
            setBackgroundColor(Color.WHITE)
            setOnApplyWindowInsetsListener { _, i ->
                setPadding(i.systemWindowInsetLeft, i.systemWindowInsetTop,
                    i.systemWindowInsetRight, i.systemWindowInsetBottom)
                i
            }
            addView(panel)
        })
        start()
    }

    private fun label(value: String, size: Float = 16f) = TextView(this).apply {
        text = value
        textSize = size
        setTextColor(Color.rgb(23, 49, 85))
        setPadding(0, dp(10), 0, dp(10))
        panel.addView(this)
    }

    private fun screen(title: String, description: String) {
        panel.removeAllViews()
        panel.addView(ImageView(this).apply { setImageResource(R.drawable.logo) }, -1, dp(84))
        label("IMPACT INTERNATIONAL   /   CLUB MEMBER", 12f)
        label(title, 29f).paint.isFakeBoldText = true
        label(description)
        status = label("", 15f).apply { setTextColor(Color.rgb(140, 61, 16)) }
    }

    private fun field(prompt: String, type: Int = TYPE_CLASS_TEXT) = EditText(this).apply {
        hint = prompt
        inputType = type
        isSingleLine = true
        isSaveEnabled = false
        panel.addView(this, -1, dp(60))
    }

    private fun button(value: String, action: () -> Unit) {
        panel.addView(Button(this).apply {
            text = value
            isAllCaps = false
            setTextColor(Color.WHITE)
            backgroundTintList = android.content.res.ColorStateList.valueOf(Color.rgb(14, 76, 139))
            setOnClickListener { action() }
        }, -1, dp(58))
    }

    private fun <T> runTask(task: () -> T, done: (T) -> Unit) {
        status.text = "Please wait..."
        fun enable(on: Boolean) {
            for (i in 0 until panel.childCount) panel.getChildAt(i).isEnabled = on
        }
        enable(false)
        worker.execute {
            val result = runCatching(task)
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                enable(true)
                status.text = ""
                result.fold(done) {
                    status.text = when (it) {
                        is Portal.Failure -> it.message
                        is org.json.JSONException -> "Check the portal address supplied by your club."
                        else -> "Could not complete the request. Check your connection and try again."
                    }
                }
            }
        }
    }

    private fun start() {
        val host = prefs.getString("host", null)
        if (host == null) return setup()
        portal = Portal("https://$host")
        Portal.active = portal
        screen("Member sign in", "Connecting to $host")
        button("Retry") { start() }
        button("Change portal") { setup() }
        runTask({ portal.json("/auth/methods") }) { methods ->
            when {
                methods.optBoolean("googleEnabled") -> {
                    screen("Google sign in", "Your club uses Google. Continue in your browser to access your card.")
                    button("Open member portal") {
                        startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse("https://$host/login")))
                    }
                }
                methods.optBoolean("memberOtpEnabled", true) -> {
                    screen("Member sign in", "Enter your details for $host. Your code goes to your registered email.")
                    val id = field("Member ID, email or phone")
                    button("Email me a code") {
                        val value = id.text.toString().trim()
                        runTask({ portal.json("/auth/otp/request", JSONObject().put("identifier", value))
                            .getString("challengeId") }) { verify(it) }
                    }
                }
                else -> {
                    screen("Member sign in", "Use your club account for $host.")
                    val id = field("Email or member ID")
                    val password = field("Password", TYPE_CLASS_TEXT or TYPE_TEXT_VARIATION_PASSWORD)
                    button("Sign in") {
                        val body = JSONObject().put("email", id.text.toString().trim())
                            .put("password", password.text.toString())
                        runTask({ portal.json("/auth/login", body) }) { card() }
                    }
                }
            }
            button("Change portal") { setup() }
        }
    }

    private fun setup() {
        screen("Connect your club", "Use only the portal address provided by your club. Enter the domain without a page path.")
        val input = field("Club portal domain", TYPE_CLASS_TEXT or TYPE_TEXT_VARIATION_URI)
        button("Continue") {
            val domain = input.text.toString().trim().removePrefix("https://").trimEnd('/')
            val uri = runCatching { URI("https://$domain") }.getOrNull()
            if (uri?.host != domain || !domain.contains('.')) status.text = "Enter a valid domain."
            else {
                prefs.edit().putString("host", domain).apply()
                start()
            }
        }
    }

    private fun verify(challenge: String) {
        screen("Check your email", "Enter the six-digit code within 10 minutes.")
        val input = field("Verification code", TYPE_CLASS_NUMBER)
        button("Verify and sign in") {
            val body = JSONObject().put("challengeId", challenge).put("code", input.text.toString())
            runTask({ portal.json("/auth/otp/verify", body) }) { card() }
        }
        button("Return to sign in") { start() }
    }

    private fun menuItem(name: String, action: () -> Unit) {
        panel.addView(TextView(this).apply {
            text = name
            textSize = 17f
            gravity = android.view.Gravity.CENTER_VERTICAL
            setTextColor(Color.rgb(18,46,82))
            setPadding(dp(14),0,dp(14),0)
            setCompoundDrawablesRelativeWithIntrinsicBounds(0,0,android.R.drawable.ic_media_next,0)
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(Color.rgb(240,246,252))
            }
            setOnClickListener { action() }
        },LinearLayout.LayoutParams(-1,dp(56)).apply { bottomMargin = dp(5) })
    }

    private fun card() {
        screen("Member home", "Your membership, club and activities")
        button("Download ID card (PDF)") {
            runTask({ portal.card() }) {
                pending = it
                startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "application/pdf"
                    putExtra(Intent.EXTRA_TITLE, "Impact-ID.pdf")
                }, 1)
            }
        }
        fun section(title: String, vararg links: Pair<String, String>) {
            label(title, 20f).apply { paint.isFakeBoldText = true; setPadding(0,dp(22),0,dp(6)) }
            links.forEach { (name, route) ->
                menuItem(name) {
                    startActivityForResult(Intent(this, MemberActivity::class.java)
                        .putExtra("route", route)
                        .putExtra("title", name), 2)
                }
            }
        }
        section("Membership",
            "My membership" to "my-membership",
            "My digital cards" to "my-id",
            "Profile and security" to "profile",
            "Member documents" to "member-documents",
            "My finances" to "finance",
            "Join a club" to "apply")
        section("My club",
            "Club members" to "my-club-members",
            "Club activity" to "community",
            "Announcements" to "announcements",
            "Directory" to "directory")
        section("Events and learning",
            "Event calendar" to "events",
            "My invitations" to "my-events",
            "Learning and certifications" to "my-certifications")
        section("Networking",
            "Discover people" to "networking",
            "My connections" to "networking/connections",
            "Networking profile" to "networking/profile",
            "Opportunities" to "community/opportunities")
        button("Sign out") {
            pending = null
            runTask({ runCatching { portal.logout() }.isSuccess }) { success ->
                Portal.active = null
                if (!success) Toast.makeText(this,"Signed out locally. The server could not be reached.",Toast.LENGTH_LONG).show()
                start()
            }
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 2) {

            if (resultCode == RESULT_OK) start()
            return
        }
        val bytes = pending ?: return
        pending = null
        val uri = data?.data ?: return
        if (resultCode == RESULT_OK && requestCode == 1) {
            runTask({ checkNotNull(contentResolver.openOutputStream(uri)).use { it.write(bytes) } }) {
                status.text = "ID card saved."
            }
        }
    }

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }
}
