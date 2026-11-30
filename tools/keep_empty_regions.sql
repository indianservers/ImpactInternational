BEGIN;
LOCK TABLE "Orgs" IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE region_scope ON COMMIT DROP AS
SELECT n."TenantId" tenant,n."Id" parent,l."Id" level,n."FiscalStartMonth" fiscal_month
FROM "Orgs" n JOIN "Associations" a ON a."Id"=n."TenantId"
JOIN "Levels" l ON l."TenantId"=n."TenantId" AND l."Name"='Region'
WHERE n."Code"='ICI-INDIA' AND a."Name"='Impact International';
DO $$ BEGIN
IF (SELECT count(*) FROM region_scope)<>1 THEN RAISE EXCEPTION 'Unexpected region scope'; END IF;
END $$;
INSERT INTO "Orgs" ("Id","TenantId","LevelId","ParentId","Name","ShortName","Code","Country","State","City","Address","Email","Phone","Website","Logo","TimeZone","Currency","Status","Version","CreatedAt","UpdatedAt","ClubType","Description","FiscalStartMonth")
SELECT gen_random_uuid(),s.tenant,s.level,s.parent,'Region-'||r.n,'','ICI-REGION-'||r.n,
       'India','','','','','','','','Asia/Kolkata','INR','Active',1,now(),now(),'Community','',s.fiscal_month
FROM region_scope s CROSS JOIN (VALUES (13),(17)) r(n)
WHERE NOT EXISTS (SELECT 1 FROM "Orgs" o WHERE o."TenantId"=s.tenant AND o."ParentId"=s.parent
  AND o."LevelId"=s.level AND regexp_replace(lower(o."Name"),'[^a-z0-9]','','g')='region'||r.n);
WITH RECURSIVE units AS (
 SELECT o."Id" id,o."Name" region FROM "Orgs" o JOIN region_scope s ON o."ParentId"=s.parent
 WHERE regexp_replace(lower(o."Name"),'[^a-z0-9]','','g') IN ('region13','region17')
 UNION ALL
 SELECT c."Id",u.region FROM units u JOIN "Orgs" c ON c."ParentId"=u.id
)
SELECT u.region,count(m."Id") FROM units u LEFT JOIN "Memberships" m ON m."ClubId"=u.id
GROUP BY u.region ORDER BY u.region;
COMMIT;
