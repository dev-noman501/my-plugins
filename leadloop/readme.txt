=== LeadLoop – Form Builder & Automation ===
Tags: form builder, contact form, forms, drag and drop, calculator
Requires at least: 6.0
Tested up to: 7.0
Requires PHP: 7.4
Stable tag: 1.0.3
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Build forms with drag and drop, place them anywhere with a shortcode, save every submission as a contact and follow up automatically with workflows.

== Description ==

LeadLoop is a form builder that runs entirely inside your WordPress site. Build a form by dragging fields into place, style it to match your site, and add it to any page or post with a shortcode.

**Features**

* Drag and drop form builder.
* 10 field types: Text, Email, Phone, Number, Paragraph, Dropdown, Single Choice, Checkboxes, Date and Calculation.
* Calculation fields that work out a total from number fields and from the values of selected options, using + - * / and parentheses.
* Full-width and half-width fields, placeholders, help text and required fields.
* Per-form styling: colours, corner radius, font size, spacing, form width and button width.
* A shortcode for every form: `[leadloop id="123"]`.
* Every submission is saved and can be viewed or deleted from the Submissions screen.
* Admin notification email for each submission, with the sender's address set as Reply-To.
* Optional auto-reply email to the person who submitted the form.
* Merge tags in email subjects and the auto-reply message: `{form_title}`, `{site_name}`, `{all_fields}` and one tag per field.
* Spam protection with a honeypot field and a nonce that is fetched at submit time, so forms keep working on cached pages.
* Rate limiting: one visitor can send a form 5 times in 10 minutes. Both numbers can be changed with the `leadloop_rate_limit` and `leadloop_rate_limit_window` filters.
* Contacts: each submission that includes an email address or phone number creates a contact, or updates the existing one. Returning people are matched by email address first and by phone number second.
* Tags: a form can add tags to its contacts automatically, and you can add or remove tags by hand.
* A timeline for every contact that shows their submissions and when each tag was added.
* CSV export of contacts, and of the submissions of a form.
* Works with the WordPress privacy tools: Tools > Export Personal Data and Tools > Erase Personal Data include a person's contact, the submissions linked to it and the submissions that contain their email address.
* Workflows that follow up automatically: send emails, add or remove tags, wait, check conditions and send webhooks.

**Automation**

A workflow has one trigger and a list of steps that run from top to bottom for each contact. Build it under LeadLoop > Workflows.

Triggers:

* A form is submitted (any form, or one form you choose).
* A tag is added to a contact (any tag, or one tag you choose).
* A tag is removed from a contact (any tag, or one tag you choose).
* A new contact is created.

Steps:

* Send an email – to the contact, or to another address. If that address is left empty the site's administration email address is used.
* Add tags – puts one or more tags on the contact.
* Remove tags – takes one or more tags off the contact.
* Send a webhook – posts the contact (name, email, phone, tags) and the answers of the form that started the workflow as JSON to a web address you choose, for example an automation tool or a CRM. Private and local addresses are refused.
* Wait – pauses for a number of minutes, hours or days before the next step.
* Continue only if – checks a rule: the contact has or does not have a tag, or an answer of the submitted form equals, does not equal, contains, is greater than, is less than, is empty or is not empty. If the rule is not true, the workflow stops for that contact.

Merge tags in workflow emails: `{name}`, `{email}`, `{phone}`, `{site_name}` and `{workflow_name}`. When the workflow was started by a form submission you can also use `{form_title}`, `{all_fields}` and one tag per field of that form.

Good to know:

* A workflow only runs while it is switched on, and only for people who are saved as a contact. A submission with no email address and no phone number does not start a workflow.
* Waits rely on WordPress's scheduled tasks (WP-Cron), which are checked about once a minute and only run when someone visits the site. On a site with few visitors the step after a wait can start later than planned. A real server cron job that calls `wp-cron.php` makes the timing reliable.
* A condition has no "otherwise" branch yet: when it is not met the workflow stops for that contact.
* The Activity screen of each workflow lists everyone who entered it, their status and a history of what happened at each step. The same history appears in the contact's timeline.

== Installation ==

1. Upload the `leadloop` folder to the `/wp-content/plugins/` directory, or install the plugin through the Plugins screen in WordPress.
2. Activate the plugin through the Plugins screen.
3. Go to LeadLoop > Add New and build your first form.
4. Copy the form's shortcode and paste it into any page or post.

== Frequently Asked Questions ==

= How do I show a form on a page? =

Open LeadLoop > All Forms, copy the shortcode next to your form and paste it into the page, post or any area that accepts shortcodes.

= Where do submissions go? =

Every submission is saved in your site's database and listed under LeadLoop > Submissions. If notifications are enabled for the form, a copy is also sent by email.

= Who receives the notification email? =

The address or addresses you enter in the form's email settings. If you leave it empty, the site's administration email address is used.

= How do calculation fields work? =

Write a formula that refers to other fields by their tag, for example `{number_1} * 2 + 10`. Number fields use the number entered. Dropdown, Single Choice and Checkboxes fields use the value you assign to each option.

= How are contacts created? =

When a form is submitted and contacts are enabled for that form, LeadLoop looks for an existing contact with the same email address. If there is none, it looks for one with the same phone number. If neither exists, a new contact is created. A submission with no email address and no phone number does not create a contact.

= Why did the step after a wait start late? =

Waits are resumed by WordPress's scheduled tasks, which only run when someone visits the site. On a quiet site set up a real server cron job that calls `wp-cron.php` every minute.

= What happens to people in a workflow when I switch it off? =

Nobody new enters it. Contacts that are waiting in it are stopped when their wait ends, and no further steps run for them.

= Can I export my data? =

Yes. LeadLoop > Contacts has an Export CSV button that exports the contacts matching the current search and tag filter. LeadLoop > Submissions has an Export CSV button once you choose a form.

= Does the form work without JavaScript? =

No. JavaScript is required to submit a form.

= What happens to my data when I delete the plugin? =

Deleting the plugin from the Plugins screen removes all forms, all saved submissions, all contacts, all tags, all workflows and their history.

== Third-party libraries ==

This plugin bundles SortableJS 1.15.6 (https://github.com/SortableJS/Sortable), released under the MIT License. It is used for drag and drop in the form builder and the workflow editor.

== Changelog ==

= 1.0.3 =
* Form fields and the button keep the colours, height, spacing and corner radius set in the form style when the theme styles them too. Dropdown text is no longer cut off.

= 1.0.2 =
* Privacy tools: export and erase now also cover the submissions that contain the email address when their contact was deleted.
* Workflows that restart each other are now stopped even when a wait step sits between them.
* Contacts: a search with "&" or "#" is kept in the CSV export and after a bulk delete.
* A submission is now saved even when its contact cannot be saved.
* Form style: corner radius, text size, spacing and width are kept inside sensible limits.
* Number fields refuse values that are too large to be a number.
* Calculations: results are rounded the same way in the browser and in the saved submission, and a formula with a wrong field name counts as invalid.
* A workflow run that was interrupted now shows the reason in its activity.
* Fixed a PHP warning when a condition step had no value, and an error when a form was saved with unexpected data.

= 1.0.1 =
* Refreshed the look of the admin screens and the front-end form.

= 1.0.0 =
* Initial release.
