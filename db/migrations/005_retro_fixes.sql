-- Lessons from the first real use.

-- The website shown on the Google listing (entered by the owner), so the Researcher checks it.
ALTER TABLE businesses ADD COLUMN listed_website text;

-- New website status "broken": a website is listed but does not load. That is a good lead.
ALTER TABLE businesses DROP CONSTRAINT businesses_website_status_check;
ALTER TABLE businesses ADD CONSTRAINT businesses_website_status_check
  CHECK (website_status IN ('unverified', 'none', 'has_website', 'broken'));
