# frozen_string_literal: true

module Jekyll
  class NewsroomIndex < Generator
    PAGE_SIZE = 10

    def generate(site)
      tab = site.collections['tabs']&.docs&.find { |doc| doc.data['layout'] == 'newsroom' }
      collection = site.collections['newsroom']
      return unless tab && collection

      releases = collection.docs.select(&:write?).sort_by { |doc| [doc.date, doc.relative_path] }.reverse
      groups = releases.group_by { |doc| doc.data['brand'].to_s.strip.downcase }
      used_slugs = []
      brands = groups.reject { |key, _| key.empty? }.sort.map do |key, articles|
        name = articles.first.data['brand'].strip
        slug = unique_slug(name, used_slugs)
        { 'key' => key, 'name' => name, 'path' => "#{tab.url}brands/#{slug}/", 'count' => articles.size }
      end

      build_listing(site, tab, tab.url, releases, brands)
      brands.each do |brand|
        build_listing(site, nil, brand['path'], groups.fetch(brand['key']), brands, brand)
      end
    end

    private

    def unique_slug(name, used)
      base = Utils.slugify(name)
      base = 'brand' if base.empty?
      slug = base
      number = 1
      while used.include?(slug)
        number += 1
        slug = "#{base}-#{number}"
      end
      used << slug
      slug
    end

    def build_listing(site, tab, root, releases, brands, brand = nil)
      pages = releases.each_slice(PAGE_SIZE).to_a
      pages = [[]] if pages.empty?
      paths = pages.each_index.map { |i| i.zero? ? root : "#{root}page/#{i + 1}/" }

      pages.each_with_index do |articles, i|
        listing = {
          'releases' => articles, 'brands' => brands, 'brand' => brand,
          'page' => i + 1, 'pages' => pages.size, 'total' => releases.size,
          'previous' => i.positive? ? paths[i - 1] : nil, 'next' => paths[i + 1]
        }

        if tab && i.zero?
          tab.data['newsroom_listing'] = listing
        else
          path = paths[i]
          title = brand ? "#{brand['name']} 新聞稿" : 'NewsRoom'
          title = "#{title} · 第 #{i + 1} 頁" if i.positive?
          page = PageWithoutAFile.new(site, site.source, path.delete_prefix('/').delete_suffix('/'), 'index.html')
          page.data.merge!('layout' => 'newsroom', 'permalink' => path, 'title' => title, 'newsroom_listing' => listing)
          site.pages << page
        end
      end
    end
  end
end
