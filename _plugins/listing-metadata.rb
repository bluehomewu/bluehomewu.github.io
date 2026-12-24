# frozen_string_literal: true

# Set descriptions before jekyll-seo-tag renders the HTML and social metadata.
Jekyll::Hooks.register :site, :pre_render do |site|
  site.pages.each do |page|
    next if page.data['description']

    case page.data['layout']
    when 'tag', 'category'
      guide = site.data['topic_guides'].dig(page.type, page.slug)
      if guide
        page.data['topic_guide'] = guide
        page.data['description'] = guide
        next
      end

      label = site.data['locales'][site.config['lang']]['layout'][page.type]
      heading = "「#{page.title.strip}」#{label}共 #{page.posts.size} 篇文章"
      posts = page.posts
    when 'home'
      next unless page.pager && page.pager.page > 1

      heading = "#{site.config['title']} 文章列表第 #{page.pager.page} 頁"
      posts = page.pager.posts
    when 'newsroom'
      listing = page.data['newsroom_listing']
      next unless listing

      heading = page.data['title']
      posts = listing['releases']
    else
      next
    end

    titles = posts.first(2).map { |post| "〈#{post.data['title']}〉" }
    page.data['description'] = "#{heading}，收錄#{titles.join('、')}。" unless titles.empty?
  end
end
