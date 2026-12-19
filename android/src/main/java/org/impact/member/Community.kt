package org.impact.member

import org.json.JSONObject

fun MemberActivity.respond(path: String) {
    val reply = field("Reply (optional)")
    for (choice in listOf("Accepted","Declined")) {
        submit(if (choice == "Accepted") "Accept" else "Decline",path) {
            obj("status" to choice,"reply" to reply.value())
        }
    }
}

fun MemberActivity.networking(route: String) {
    when (route) {
        "networking/profile" -> load("/networking/me") { p ->
            if (!p.optBoolean("eligible")) label("An active membership is required to publish your profile.")
            else {
                val edit = form(p,"company designation industry profession businessCategory businessSubcategory businessDescription workLocation website city state country networking",
                    "visible allowRequests","skills interests expertise businessTags")
                submit("Save networking profile","/networking/me","PUT",data=edit)
            }
        }
        "networking/connections" -> {
            button("Incoming requests") { open("Incoming requests") { connections("incoming") } }
            button("Accepted connections") { open("Accepted connections") { connections("accepted") } }
            connections("all")
        }
        else -> {
            button("Recommended people") { open("Recommendations") {
                feed("Recommendations","/community/recommendations") { person(it) }
            } }
            feed("Discover people","/networking/people",true) { person(it) }
        }
    }
}

private fun MemberActivity.connections(view: String) {
    feed("Connections","/networking/connections?view=$view") { r ->
        r.optJSONObject("profile")?.let { person(it) }
        show(r,"message status at")
        if (r.optBoolean("canRespond")) respond("/networking/connections/"+r.str("id")+"/respond")
    }
}

private fun MemberActivity.person(p: JSONObject) {
    val name = p.str("displayName").ifBlank { p.str("name") }
    label(name,19)
    show(p,"company designation city businessCategory skills")
    val path = "/networking/people/"+p.str("id")
    button("View profile") { open(name) {
        load(path) { detail ->
            show(detail,"company designation industry profession businessCategory businessSubcategory businessDescription businessTags workLocation city state country website skills interests expertise networking")
            if (detail.optBoolean("canRequest")) {
                val message = field("Introduce yourself")
                submit("Send connection request","$path/connect",pop=true) { obj("message" to message.value()) }
            }
        }
    } }
}

fun MemberActivity.community() {
    button("Opportunities") { open("Opportunities") { opportunities() } }
    button("Following and weekly digest") { open("Following") { following() } }
    button("My participation") { open("My participation") {
        load("/community/participation/me") { result ->
            show(result,"verifiedHours")
            result.list("milestones").forEach { block { show(it,"title current target earned") } }
            result.list("certificates").forEach { c -> block {
                show(c,"activitySnapshot number status issuedAt")
                if (c.str("status") == "Issued") save("Save certificate","/community/certificates/"+c.str("id")+"/download","Participation.pdf")
            } }
            result.list("items").forEach { r -> block {
                show(r,"title role hours verified consent")
                val visible = check("Show my name publicly",r.optBoolean("publicName"))
                for (decision in listOf("Accepted","Declined")) {
                    submit(if (decision == "Accepted") "Accept participation" else "Decline participation",
                        "/community/participation/"+r.str("id")+"/consent") {
                        obj("decision" to decision,"publicName" to visible.isChecked,"version" to r.optLong("version"))
                    }
                }
            } }
            if (result.list("items").isEmpty()) label("No participation records.")
        }
    } }
    feed("Activity","/community/posts",true) { p ->
        label(p.str("title"),20)
        show(p,"organization author activityOn category location")
        label(p.str("body"))
        show(p,"participants volunteerHours linkUrl")
        p.list("taggedMembers").forEach { show(it,"name role") }
        p.list("media").forEach { media ->
            val url = "/community/media/"+media.str("id")+"/content"
            val name = media.str("fileName")
            val mime = media.str("mimeType")
            if (mime.startsWith("image/")) button("View $name") { open(name) { image(url) } }
            save("Save $name",url,name,mime)
        }
        val path = "/community/posts/"+p.str("id")
        val liked = p.optBoolean("liked")
        submit((if (liked) "Unlike" else "Like")+" · "+p.optInt("likes"),"$path/reaction","PUT") {
            obj("liked" to !liked)
        }
        button("Comments · "+p.optInt("comments")) { open("Comments") {
            val text = field("Write a comment")
            submit("Post comment","$path/comments") { obj("body" to text.value()) }
            feed("Comments","$path/comments") { c ->
                label(c.str("author"),18)
                label(c.str("body"))
                label(c.str("createdAt"),14)
                if (c.optBoolean("canHide")) submit("Hide comment","/community/comments/"+c.str("id")+"/hide")
            }
        } }
    }
}

fun MemberActivity.opportunities(filter: String = "") {
    if (filter.isEmpty()) {
        button("Post an opportunity") { open("New opportunity") { opportunityForm(JSONObject()) } }
        button("My opportunities") { open("My opportunities") { opportunities("?mine=true") } }
        button("Matching opportunities") { open("Matches") { opportunities("?matches=true") } }
    }
    feed("Opportunities","/opportunities$filter",true) { o ->
        label(o.str("title"),20)
        label(o.str("body"))
        show(o,"author category subcategory tags city closesOn status responses")
        val path = "/opportunities/"+o.str("id")
        if (o.optBoolean("canManage")) {
            button("Edit opportunity") { open("Edit opportunity") { opportunityForm(o) } }
            button("View responses") { open("Responses") {
                feed("Responses","$path/responses") { show(it,"name displayName message createdAt") }
            } }
            submit("Delete opportunity",path,"DELETE")
        } else if (o.str("status") == "Open" && !o.optBoolean("responded")) {
            val reply = field("Your introduction")
            submit("Respond","$path/respond") { obj("message" to reply.value()) }
        } else if (o.optBoolean("responded")) label("Response sent")
    }
}

private fun MemberActivity.opportunityForm(o: JSONObject) {
    label("Use YYYY-MM-DD for the closing date.")
    val edit = form(o,"title body category subcategory city closesOn",lists="tags")
    val existing = o.has("id")
    val close = if (existing) check("Closed",o.str("status") == "Closed") else null
    submit("Save opportunity",if (existing) "/opportunities/"+o.str("id") else "/opportunities",
        if (existing) "PUT" else "POST",true) {
        edit().put("status",if (close?.isChecked == true) "Closed" else "Open")
    }
}

private fun MemberActivity.following() {
    button("Preview weekly digest") { open("Weekly digest") {
        load("/community/digest/preview") { result ->
            show(result,"total")
            result.list("items").forEach { block { show(it,"title organization activityOn body") } }
        }
    } }
    load("/community/following") { data ->
        val enabled = data.optJSONObject("digest")?.optBoolean("enabled") == true
        submit(if (enabled) "Disable weekly email" else "Enable weekly email","/community/digest","PUT") {
            obj("enabled" to !enabled)
        }
        fun option(kind: String, id: String, title: String) {
            val active = data.list("follows").any { it.str("kind") == kind && it.str("target") == id }
            submit((if (active) "Unfollow · " else "Follow · ")+title,"/community/following","PUT") {
                obj("kind" to kind,"target" to id,"following" to !active)
            }
        }
        label("Topics",19)
        data.optJSONArray("topics")?.let { topics ->
            repeat(topics.length()) { option("Topic",topics.optString(it),topics.optString(it)) }
        }
        label("Organizations",19)
        data.list("organizations").forEach { option("Organization",it.str("id"),it.str("name")) }
    }
}
