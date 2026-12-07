-- Portfolio accepts any file format. Keep the existing private bucket and 20 MiB limit.
do $$ begin
 if not exists(select 1 from storage.buckets where id='portfolio-files') then
  raise exception 'Nedostaje postojece FormaPoint portfolio spremiste. Pokrenite u FormaPoint bazi.';
 end if;
 update storage.buckets set public=false,file_size_limit=20971520,allowed_mime_types=null where id='portfolio-files';
end $$;
