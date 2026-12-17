INSERT INTO users (display_name) VALUES
  ('North Loop Compute'), ('Decommissioned Dreams'), ('Heap & Sons'),
  ('Bare Metal Matchmakers'), ('Layer Eight Supply'), ('Cool Story Systems'),
  ('tensor_tamer'), ('thread_ripper_47'), ('segfault_sally'), ('packet_wrangler');

INSERT INTO auctions (slug, title, kicker, category, art, opening_price_cents, ends_at,
  seller_id, location, condition, description, specs)
SELECT seed.slug, seed.title, seed.kicker, seed.category, seed.art, seed.price_cents,
  now() + seed.duration, users.id, seed.location, seed.condition, seed.description, seed.specs::jsonb
FROM (VALUES
  ('nvidia-h100-sxm-80gb', 'NVIDIA H100 SXM 80GB', 'Retired from a very serious rack', 'GPUs', 'gpu',
    1845000, interval '2 hours 14 minutes', 'North Loop Compute', 'Minneapolis, MN', 'Used · Fully tested',
    'A production-pulled H100 accelerator with a clean diagnostic report. It spent its first career training recommendation models and is ready for something more interesting.',
    '[["Memory", "80GB HBM3"], ["Interface", "SXM5"], ["TDP", "700W"], ["Included", "Protective carrier"]]'),
  ('amd-epyc-9654', 'AMD EPYC 9654 · 96 cores', 'Has seen things. Mostly Kubernetes.', 'CPUs', 'cpu',
    472500, interval '5 hours 48 minutes', 'Decommissioned Dreams', 'Columbus, OH', 'Open box · Bench tested',
    'Ninety-six Zen 4 cores looking for a loving socket. Removed during a capacity refresh, cleaned, inspected, and tested under sustained all-core load.',
    '[["Cores / threads", "96 / 192"], ["Base clock", "2.4 GHz"], ["Socket", "SP5"], ["L3 cache", "384MB"]]'),
  ('one-point-five-tb-ddr5-ecc', '1.5TB DDR5 ECC memory kit', 'Enough RAM to finally open Chrome', 'Memory', 'memory',
    689000, interval '38 minutes', 'Heap & Sons', 'Ashburn, VA', 'Used · Matched set',
    'A matched set of twenty-four 64GB DDR5 ECC RDIMMs. Every module passed a 72-hour memory test, which is more rest than any of us got this week.',
    '[["Capacity", "24 × 64GB"], ["Speed", "DDR5-4800"], ["Type", "ECC RDIMM"], ["Test result", "0 errors / 72 hours"]]'),
  ('supermicro-4u-gpu-chassis', 'Supermicro 4U GPU chassis', 'Rack mount, emotionally available', 'Chassis', 'chassis',
    212000, interval '27 hours', 'Bare Metal Matchmakers', 'Chicago, IL', 'Used · Minor rack wear',
    'A dense 4U platform for up to eight double-width accelerators. Fans are loud, airflow is excellent, and the bezel has only the tasteful amount of data-center patina.',
    '[["GPU capacity", "8 × double-width"], ["Power", "4 × 2,000W"], ["Drive bays", "24 × 2.5-inch"], ["Rails", "Included"]]'),
  ('quantum-2-400g-switch', 'NVIDIA Quantum-2 400Gb switch', 'Latency has left the chat', 'Networking', 'switch',
    1275000, interval '7 hours 6 minutes', 'Layer Eight Supply', 'Dallas, TX', 'Certified refurbished',
    'A 64-port NDR InfiniBand switch for clusters that have places to be. Firmware is current, ports are verified, and both redundant power supplies are included.',
    '[["Ports", "64 × NDR 400Gb/s"], ["Throughput", "51.2Tb/s"], ["Form factor", "1U"], ["Airflow", "Port-to-power"]]'),
  ('direct-to-chip-cooling-loop', 'Direct-to-chip cooling loop', 'Please don''t spill it', 'Cooling', 'cooling',
    98000, interval '59 hours', 'Cool Story Systems', 'Austin, TX', 'New old stock',
    'A sealed dual-block liquid cooling assembly sized for a 2U compute sled. Pressure-tested, leak-free, and considerably less alarming than the prototype looked.',
    '[["Cold plates", "2 × nickel-plated copper"], ["Tubing", "EPDM, quick disconnect"], ["Rated load", "1,200W"], ["Coolant", "Not included"]]')
) AS seed(slug, title, kicker, category, art, price_cents, duration, seller, location, condition, description, specs)
JOIN users ON users.display_name = seed.seller;
