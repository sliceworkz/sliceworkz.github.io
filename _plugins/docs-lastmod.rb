# Gives every documentation page the date of the last commit that changed it, as last_modified_at.
Jekyll::Hooks.register :docs, :post_init do |doc|
  date = `git log -1 --pretty="%ad" --date=iso -- "#{doc.path}" 2>/dev/null`.strip
  doc.data['last_modified_at'] = date unless date.empty?
end
