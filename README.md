# Vacation planner

The website displays a color-coded calendar after sign-in. Select a date to schedule activities, record a hotel booking, or write notes. Use **Save day** to store the changes in Supabase.

## Supabase setup

1. Run [the schema](supabase/schema.sql) in the selected project's SQL Editor.
2. Provision an owner through Supabase Auth. Use an email and password account for the planner.
3. Insert the owner's calendar dates into `vacation_planner_days`. Keep private itinerary data in Supabase.
4. Set the project URL and its publishable key in [config.js](config.js).

Database policies let each signed-in owner read their own calendar and update their own plans. Calendar dates and flight details are set by the administrator. The app asks the user to sign in after a page reload because it keeps the session in memory.

## GitHub Pages

Set the Pages publishing source to the `main` branch and the repository root. The site uses plain HTML, CSS, and JavaScript. To preview locally, serve this directory over HTTP.
